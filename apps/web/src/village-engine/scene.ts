/**
 * Plain Three.js scene controller for the village engine. Owns the renderer,
 * damped orbit/pan/zoom camera, raycasted build/erase input, and frame loop.
 */

import * as THREE from "three";
import {
  createWorldSim,
  stepWorldSim,
  type ChronicleEntry,
  type CohortPresetId,
  type InventionKind,
  type PlayerInfluenceKind,
  type TerritoryPhase,
  type TerritoryWinner,
  type VillagerSpecies,
  type WorldSimAction,
  type WorldSimAgent,
  type WorldSimSeason,
  type WorldSimShockKind,
  type WorldSimState,
} from "@blocks/core";

import {
  createAmbientDetails,
  type AmbientDetails,
} from "./ambientDetails";
import { createAtmosphereLayer, type AtmosphereLayer } from "./atmosphere";
import { createVillageAudio } from "./audio";
import {
  TILE_SIZE,
  createVillageMeshLayer,
  gridToWorld,
  sampleTerrainHeight,
  type SimBuildingVisual,
} from "./buildings";
import { resolveFabric } from "./fabric";
import { createFabricLayer, type FabricLayer } from "./fabricRenderer";
import {
  createHighWaterBleedLayer,
  type HighWaterBleedLayer,
} from "./highWaterBleed";
import {
  createVillageLife,
  type VillageLife,
  type VillagePersonalitySummary,
} from "./life";
import { createWatercolorComposer } from "./postprocess";
import {
  disposeWashResources,
  PAPER_COLOR,
  washUniforms,
} from "./paint";
import {
  resolveWorld,
  type BuildingKind,
  type VillagePlan,
} from "./resolve";
import {
  createRoadWearOverlay,
  getWearAt,
  stepWearDecay,
  type RoadWearOverlay,
} from "./roadWear";
import {
  deriveDefaultBuildingWear,
  deriveSimTileWear,
  simBuildingRenderKind,
  tileLifecycleState,
} from "./simBuildingState";
import {
  createSluiceMachineryLayer,
  type SluiceMachineryLayer,
} from "./sluiceMachinery";
import {
  inspectVillageSnapshot,
  type VillageSessionInspection,
} from "./session";
import {
  downloadPostcard,
  loadVillageFromStorage,
  saveVillageToStorage,
} from "./storage";
import {
  WORLD_SIM_AGENT_PICK_RADIUS,
  createTerritoryOverlay,
  isSimSpeed,
  pickNearestWorldSimAgentAlongRay,
  placementInfluenceAction,
  territoryVillagerPace,
  worldSimAgentWorldPosition,
  worldToTerritoryTile,
  type SimSpeed,
  type TerritoryOverlay,
  type TerritoryPlacementKind,
} from "./territoryOverlay";
import {
  GRID_SIZE,
  MAX_HEIGHT,
  MAX_WATER_HEIGHT,
  coordKey,
  createVillageWorld,
  createVillageWorldFromState,
} from "./world";

export type { SimSpeed } from "./territoryOverlay";

export type VillageTool = "build" | "land" | "water" | "trees";

export interface VillageTerritoryStatus {
  westSpecies: VillagerSpecies;
  eastSpecies: VillagerSpecies;
  westTiles: number;
  eastTiles: number;
  population: number;
  buildings: number;
  ruinsCount: number;
  tradeExchanges: number;
  raidCount: number;
  tension: number;
  phase: TerritoryPhase;
  winner: TerritoryWinner;
  erasedCount: number;
  gossipExchanges: number;
  wornRoadCount: number;
  topWhisper: string;
  complementarity: number;
  season: WorldSimSeason;
  noticeBoards: number;
  townHalls: number;
  markets: number;
  walls: number;
  gates: number;
  boardPostsCount: number;
  boardReadsCount: number;
  activeProposals: number;
  chronicle: ChronicleEntry[];
  inventionsDiscoveredCount: number;
  roster: Array<{ id: string; name: string }>;
}

/** Projects the core `WorldSimState` onto the scene's status contract. */
export function villageTerritoryStatusFromWorldSim(
  worldSim: WorldSimState
): VillageTerritoryStatus {
  let noticeBoards = 0;
  let townHalls = 0;
  let markets = 0;
  let walls = 0;
  let gates = 0;
  for (const tile of worldSim.tiles) {
    if (tile.building === "notice_board") noticeBoards += 1;
    else if (tile.building === "town_hall") townHalls += 1;
    else if (tile.building === "market") markets += 1;
    else if (tile.building === "wall") walls += 1;
    else if (tile.building === "gate") gates += 1;
  }
  return {
    westSpecies: worldSim.westSpecies,
    eastSpecies: worldSim.eastSpecies,
    westTiles: worldSim.westTileCount,
    eastTiles: worldSim.eastTileCount,
    population: worldSim.agents.length,
    buildings: worldSim.westBuildings + worldSim.eastBuildings,
    ruinsCount: worldSim.ruinsCount,
    tradeExchanges: worldSim.tradeExchanges,
    raidCount: worldSim.raidCount,
    tension: worldSim.tension,
    phase: worldSim.phase,
    winner: worldSim.winner,
    erasedCount: worldSim.erasedCount,
    gossipExchanges: worldSim.gossipExchanges,
    wornRoadCount: worldSim.wornRoadCount,
    topWhisper: worldSim.topWhisper,
    complementarity: worldSim.complementarity,
    season: worldSim.season,
    noticeBoards,
    townHalls,
    markets,
    walls,
    gates,
    boardPostsCount: worldSim.boardPostsCount,
    boardReadsCount: worldSim.boardReadsCount,
    activeProposals: worldSim.proposals.filter(
      (proposal) => !proposal.completed
    ).length,
    chronicle: (worldSim.chronicle ?? []).map((entry) => ({ ...entry })),
    inventionsDiscoveredCount: worldSim.inventionsDiscoveredCount ?? 0,
    roster: worldSim.agents.map((agent) => ({
      id: agent.id,
      name: agent.name,
    })),
  };
}

/** Deep, immutable snapshot of a `WorldSimAgent` for React inspection. */
export function cloneWorldSimAgent(agent: WorldSimAgent): WorldSimAgent {
  const beliefs: WorldSimAgent["beliefs"] = {};
  for (const key of Object.keys(agent.beliefs)) {
    const index = Number(key);
    const belief = agent.beliefs[index];
    if (belief) beliefs[index] = { ...belief };
  }
  const sourceInventions = agent.inventions ?? {};
  const inventions: WorldSimAgent["inventions"] = {};
  for (const key of Object.keys(sourceInventions) as InventionKind[]) {
    const knowledge = sourceInventions[key];
    if (knowledge) inventions[key] = { ...knowledge };
  }
  return {
    ...agent,
    temperament: { ...agent.temperament },
    beliefs,
    rumors: agent.rumors.map((rumor) => ({ ...rumor })),
    inventions,
    friction: { ...agent.friction },
    trace: {
      ...agent.trace,
      motiveScores: { ...agent.trace.motiveScores },
    },
  };
}

export interface VillageSceneRendererStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export interface VillageSceneInspection extends VillageSessionInspection {
  live: true;
  dusk: boolean;
  simSpeed: SimSpeed;
  tool: VillageTool;
  renderer: VillageSceneRendererStats;
}

export interface VillageSceneApi {
  undo(): void;
  redo(): void;
  reset(): void;
  setDusk(dusk: boolean): void;
  setTool(tool: VillageTool): void;
  toggleMute(): boolean;
  capturePostcard(): boolean;
  setPersonalityPreset(preset: CohortPresetId): VillagePersonalitySummary;
  getPersonalitySummary(): VillagePersonalitySummary;
  setSimSpeed(speed: SimSpeed): void;
  resetTerritory(west?: VillagerSpecies, east?: VillagerSpecies): void;
  selectAgent(id: string | null, focus?: boolean): void;
  setTrustLensEnabled(enabled: boolean): void;
  triggerShock(shock: WorldSimShockKind): void;
  inspect(): VillageSceneInspection;
  dispose(): void;
}

export interface VillageSceneStatus {
  canUndo: boolean;
  canRedo: boolean;
  buildingCount: number;
  dusk: boolean;
  tool: VillageTool;
  hoverLabel: string | null;
  isMuted: boolean;
  personalityPreset: CohortPresetId;
  personalityLabel: string;
  personalityWhisper: string;
  simSpeed: SimSpeed;
  selectedAgent: WorldSimAgent | null;
  trustLensEnabled: boolean;
  territory: VillageTerritoryStatus;
}

const BUILDING_TITLES: Record<BuildingKind, string> = {
  cottage: "Cottage",
  bakery: "Bakery",
  inn: "Inn",
  lighthouse: "Lighthouse",
  chapel: "Chapel",
  tower: "Tower",
  windmill: "Windmill",
  market: "Market",
  bridge: "Stone Bridge",
  dock: "Dock",
};

type MeshLayer = ReturnType<typeof createVillageMeshLayer>;

const DAY_BG = new THREE.Color(PAPER_COLOR);
const DUSK_BG = new THREE.Color("#2c2732");
const DAY_SUN = new THREE.Color("#fff1d6");
const DUSK_SUN = new THREE.Color("#b7b6e6");
const DAY_HEMI_SKY = new THREE.Color("#fffaf0");
const DUSK_HEMI_SKY = new THREE.Color("#7d84b5");
const DAY_HEMI_GROUND = new THREE.Color("#d9c9a8");
const DUSK_HEMI_GROUND = new THREE.Color("#3b3d57");
const HIGH_WATER_BG = new THREE.Color("#e6eeeb");
const HIGH_WATER_SUN = new THREE.Color("#e8f1f5");
const HIGH_WATER_HEMI_SKY = new THREE.Color("#dfe9e4");
const WINTER_BG = new THREE.Color("#eef3f8");
const WINTER_SUN = new THREE.Color("#dfeaf8");
const WINTER_HEMI_SKY = new THREE.Color("#e3ecf7");
const DAY_FOG_NEAR = 42;
const DAY_FOG_FAR = 95;
const HIGH_WATER_FOG_NEAR = 36;
const HIGH_WATER_FOG_FAR = 84;
const WINTER_FOG_NEAR = 30;
const WINTER_FOG_FAR = 74;
const BLOOM_WETNESS = 1;
const HIGH_WATER_WETNESS = 1.4;
const WINTER_WETNESS = 0.9;
const SEASON_BLEND_RATE = 2.4;

const CLICK_THRESHOLD_PX = 6;
const ORBIT_SPEED = 0.0055;
const ZOOM_SPEED = 0.0012;
const WORLD_SIM_ISLAND_MARGIN = 0.82;
const WORLD_SIM_BUILDING_CAP = 48;

interface Point3 {
  x: number;
  y: number;
  z: number;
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

function disposeObject(root: THREE.Object3D): void {
  const disposedMaterials = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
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

export function mountVillageScene(
  canvas: HTMLCanvasElement,
  onStatus: (s: VillageSceneStatus) => void
): VillageSceneApi {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = DAY_BG.clone();
  scene.fog = new THREE.Fog(PAPER_COLOR, 42, 95);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 240);
  const composer = createWatercolorComposer(renderer, scene, camera);

  const hemiLight = new THREE.HemisphereLight(
    DAY_HEMI_SKY.getHex(),
    DAY_HEMI_GROUND.getHex(),
    1.15
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(DAY_SUN.getHex(), 1.55);
  sunLight.position.set(16, 26, 12);
  washUniforms.uSunDir.value.copy(sunLight.position).normalize();
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  const shadowCam = sunLight.shadow.camera;
  const shadowExtent = GRID_SIZE * TILE_SIZE * 0.85;
  shadowCam.left = -shadowExtent;
  shadowCam.right = shadowExtent;
  shadowCam.top = shadowExtent;
  shadowCam.bottom = -shadowExtent;
  shadowCam.near = 1;
  shadowCam.far = 120;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // World + resolution.
  const savedState = loadVillageFromStorage();
  let world = savedState
    ? createVillageWorldFromState(savedState)
    : createVillageWorld();
  let plan: VillagePlan = resolveWorld(world.getState());
  let dusk = false;
  let tool: VillageTool = "build";
  let selectedAgentId: string | null = null;
  let trustLensEnabled = false;
  let hoverLabel: string | null = null;
  let hoverCacheKey: string | null = null;
  let worldSim: WorldSimState = createWorldSim({
    seed: 42,
    westSpecies: "otter",
    eastSpecies: "badger",
  });
  // Seasonally blended daytime palette. Held in reusable colors so the frame
  // loop lerps toward the current season with zero allocations.
  const seasonBg = DAY_BG.clone();
  const seasonSun = DAY_SUN.clone();
  const seasonHemiSky = DAY_HEMI_SKY.clone();
  const seasonTargetBg = DAY_BG.clone();
  const seasonTargetSun = DAY_SUN.clone();
  const seasonTargetHemiSky = DAY_HEMI_SKY.clone();
  let seasonFogNear = DAY_FOG_NEAR;
  let seasonFogFar = DAY_FOG_FAR;
  let seasonWetness = BLOOM_WETNESS;
  let seasonTargetFogNear = DAY_FOG_NEAR;
  let seasonTargetFogFar = DAY_FOG_FAR;
  let seasonTargetWetness = BLOOM_WETNESS;
  const setSeasonTarget = (season: WorldSimSeason): void => {
    if (season === "high_water") {
      seasonTargetBg.copy(HIGH_WATER_BG);
      seasonTargetSun.copy(HIGH_WATER_SUN);
      seasonTargetHemiSky.copy(HIGH_WATER_HEMI_SKY);
      seasonTargetFogNear = HIGH_WATER_FOG_NEAR;
      seasonTargetFogFar = HIGH_WATER_FOG_FAR;
      seasonTargetWetness = HIGH_WATER_WETNESS;
      return;
    }
    if (season === "winter") {
      seasonTargetBg.copy(WINTER_BG);
      seasonTargetSun.copy(WINTER_SUN);
      seasonTargetHemiSky.copy(WINTER_HEMI_SKY);
      seasonTargetFogNear = WINTER_FOG_NEAR;
      seasonTargetFogFar = WINTER_FOG_FAR;
      seasonTargetWetness = WINTER_WETNESS;
      return;
    }
    seasonTargetBg.copy(DAY_BG);
    seasonTargetSun.copy(DAY_SUN);
    seasonTargetHemiSky.copy(DAY_HEMI_SKY);
    seasonTargetFogNear = DAY_FOG_NEAR;
    seasonTargetFogFar = DAY_FOG_FAR;
    seasonTargetWetness = BLOOM_WETNESS;
  };
  const pendingActions: WorldSimAction[] = [];
  let simSpeed: SimSpeed = 1;
  const realizedWorldSimBuildings = new Map<
    number,
    { x: number; z: number }
  >();
  const simTileByCell = new Map<string, number>();
  const audio = createVillageAudio();

  const queueInfluenceAction = (
    influence: PlayerInfluenceKind,
    worldX: number,
    worldZ: number,
    worldSize: number
  ): void => {
    const tile = worldToTerritoryTile(worldX, worldZ, {
      worldSize,
      width: worldSim.width,
      height: worldSim.height,
    });
    pendingActions.push({
      type: "place_influence",
      x: tile.x,
      y: tile.y,
      influence,
    });
  };

  const queuePlacementInfluence = (
    kind: TerritoryPlacementKind,
    worldX: number,
    worldZ: number,
    worldSize: number
  ): void => {
    const action = placementInfluenceAction(kind, worldX, worldZ, {
      worldSize,
      width: worldSim.width,
      height: worldSim.height,
    });
    if (action.type === "place_influence") pendingActions.push(action);
  };

  const queueCellInfluences = (
    cell: { x: number; z: number },
    beforeGardens: ReadonlySet<string>
  ): void => {
    const state = world.getState();
    const worldSize = state.size * TILE_SIZE;
    const resolved = plan.buildings.find(
      (building) => building.x === cell.x && building.z === cell.z
    );
    if (resolved) {
      const [worldX, , worldZ] = gridToWorld(
        resolved.x,
        resolved.z,
        state.size,
        resolved.baseElevation
      );
      queuePlacementInfluence(resolved.kind, worldX, worldZ, worldSize);
    }
    for (const garden of plan.gardens) {
      if (beforeGardens.has(`${garden.x},${garden.z}`)) continue;
      const [worldX, , worldZ] = gridToWorld(
        garden.x,
        garden.z,
        state.size,
        garden.elevation
      );
      queuePlacementInfluence("garden", worldX, worldZ, worldSize);
    }
  };

  const meshLayer: MeshLayer = createVillageMeshLayer();
  scene.add(meshLayer.group);

  const fabricLayer: FabricLayer = createFabricLayer();
  scene.add(fabricLayer.group);

  const territoryOverlay: TerritoryOverlay = createTerritoryOverlay(scene);

  const roadWearOverlay: RoadWearOverlay = createRoadWearOverlay(
    world.getState()
  );
  scene.add(roadWearOverlay.group);

  const atmosphere: AtmosphereLayer = createAtmosphereLayer(
    world.getState().size
  );
  scene.add(atmosphere.group);

  const sluiceMachinery: SluiceMachineryLayer =
    createSluiceMachineryLayer(scene);
  const highWaterBleed: HighWaterBleedLayer =
    createHighWaterBleedLayer(scene);

  const terrainSurfaceAtGrid = (
    state: ReturnType<typeof world.getState>,
    gx: number,
    gz: number
  ): number => sampleTerrainHeight(state, gx, gz);

  const rebuildWaterLayers = (
    state: ReturnType<typeof world.getState>
  ): void => {
    const offset = ((state.size - 1) * TILE_SIZE) / 2;
    sluiceMachinery.rebuild(state, (worldX, worldZ) =>
      terrainSurfaceAtGrid(
        state,
        (worldX + offset) / TILE_SIZE,
        (worldZ + offset) / TILE_SIZE
      )
    );
    highWaterBleed.rebuild(
      state,
      (gx, gz) => terrainSurfaceAtGrid(state, gx, gz),
      0.5
    );
  };

  const life: VillageLife = createVillageLife(world.getState().seed, {
    onCommitBlueprint(x: number, z: number): void {
      const beforeGardens = new Set(
        plan.gardens.map((garden) => `${garden.x},${garden.z}`)
      );
      if (!world.place(x, z)) return;
      refresh({ x, z });
      queueCellInfluences({ x, z }, beforeGardens);
      persist();
    },
  });
  scene.add(life.group);

  const ambientDetails: AmbientDetails = createAmbientDetails(
    scene,
    world.getState()
  );
  // Hover ghost.
  const ghost = new THREE.Group();
  ghost.visible = false;
  const ghostSize = Math.max(TILE_SIZE * 0.9, 0.25);
  const ghostGeo = new THREE.BoxGeometry(ghostSize, ghostSize, ghostSize);
  const ghostSolidMat = new THREE.MeshBasicMaterial({
    color: 0xf8e4b0,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const ghostSolid = new THREE.Mesh(ghostGeo, ghostSolidMat);
  ghost.add(ghostSolid);
  const ghostEdgesMat = new THREE.LineBasicMaterial({
    color: 0x8a6a3c,
    transparent: true,
    opacity: 0.85,
  });
  const ghostEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(ghostGeo),
    ghostEdgesMat
  );
  ghost.add(ghostEdges);
  scene.add(ghost);

  // --- Camera orbit/pan/zoom state -----------------------------------------
  const fitDistance =
    (GRID_SIZE * TILE_SIZE * 0.5) /
    Math.tan((camera.fov * Math.PI) / 360) *
    1.18;
  const minDistance = fitDistance * 0.32;
  const maxDistance = fitDistance * 1.9;
  const panLimit = GRID_SIZE * TILE_SIZE * 0.45;

  let yaw = 0.62;
  // Heroic storybook framing: lower polar angle (~0.92 rad from vertical).
  let pitch = 0.65;
  // ~35% closer than the full-island fit so the hamlet, bridge, critters, and
  // coastal cliffs fill the viewport.
  const defaultDistance = fitDistance * 0.52;
  let distance = defaultDistance;
  let targetYaw = yaw;
  let targetPitch = pitch;
  let targetDistance = distance;
  const panTarget = new THREE.Vector3(0, 0, 0);
  const panGoal = new THREE.Vector3(0, 0, 0);

  const applyCamera = (): void => {
    const cosPitch = Math.cos(pitch);
    camera.position.set(
      panTarget.x + distance * cosPitch * Math.sin(yaw),
      panTarget.y + distance * Math.sin(pitch),
      panTarget.z + distance * cosPitch * Math.cos(yaw)
    );
    camera.lookAt(panTarget);
  };

  // --- Input ---------------------------------------------------------------
  interface PointerState {
    id: number;
    button: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    panning: boolean;
  }
  let activePointer: PointerState | null = null;
  const pointerNdc = new THREE.Vector2(0, 0);
  let hoverActive = false;
  let hoverCell: { x: number; z: number } | null = null;
  const raycaster = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const rayHit = new THREE.Vector3();

  const updateWashPlan = (
    state: ReturnType<typeof world.getState>,
    nextPlan: VillagePlan
  ): void => {
    const centers = washUniforms.uPaintCenters.value;
    let count = 0;
    let sumX = 0;
    let sumZ = 0;
    for (const building of nextPlan.buildings) {
      const [wx, , wz] = gridToWorld(
        building.x,
        building.z,
        state.size,
        building.baseElevation
      );
      sumX += wx;
      sumZ += wz;
      if (count >= centers.length - 1) continue;
      let radius = 2.9 + Math.min(building.height, 4) * 0.55;
      if (
        building.kind === "lighthouse" ||
        building.kind === "windmill" ||
        building.kind === "chapel"
      ) {
        radius += 0.8;
      } else if (building.kind === "bridge" || building.kind === "dock") {
        radius = Math.max(2.4, radius - 0.6);
      }
      centers[count]!.set(wx, wz, radius);
      count += 1;
    }
    const buildingCount = nextPlan.buildings.length;
    if (buildingCount > 0 && count < centers.length) {
      // One soft hamlet-wide bloom anchor around the settled center.
      centers[count]!.set(
        sumX / buildingCount,
        sumZ / buildingCount,
        4.6 + Math.min(buildingCount, 10) * 0.22
      );
      count += 1;
    }
    for (let i = count; i < centers.length; i += 1) {
      centers[i]!.set(0, 0, 0);
    }
    washUniforms.uPaintCount.value = count;
    washUniforms.uIslandRadius.value = state.size * TILE_SIZE * 0.52;
  };

  const emitStatus = (): void => {
    const personality = life.getPersonalitySummary();
    const selectedSource =
      selectedAgentId !== null
        ? worldSim.agents.find((agent) => agent.id === selectedAgentId) ?? null
        : null;
    if (selectedAgentId !== null && selectedSource === null) {
      selectedAgentId = null;
    }
    onStatus({
      canUndo: world.canUndo(),
      canRedo: world.canRedo(),
      buildingCount: plan.buildings.length,
      dusk,
      tool,
      hoverLabel,
      isMuted: audio.isMuted(),
      personalityPreset: personality.preset,
      personalityLabel: personality.label,
      personalityWhisper: personality.whisper,
      simSpeed,
      selectedAgent:
        selectedSource !== null ? cloneWorldSimAgent(selectedSource) : null,
      trustLensEnabled,
      territory: villageTerritoryStatusFromWorldSim(worldSim),
    });
  };

  const applySelectedAgentId = (nextId: string | null): void => {
    if (selectedAgentId === nextId) return;
    selectedAgentId = nextId;
    emitStatus();
  };

  const updateStatus = (): void => {
    const state = world.getState();
    const currentPlan = resolveWorld(state);
    plan = currentPlan;
    emitStatus();
  };

  function persist(): void {
    saveVillageToStorage(world.getState());
  }

  const syncWorldSimVisuals = (sim: WorldSimState): void => {
    const state = world.getState();
    const season = sim.season;
    const visuals = new Map<string, SimBuildingVisual>();
    for (const building of plan.buildings) {
      const cellKey = `${building.x},${building.z}`;
      const tileIndex = simTileByCell.get(cellKey);
      if (tileIndex !== undefined) {
        const tile = sim.tiles[tileIndex];
        if (tile) {
          const lifecycle = tileLifecycleState(tile, sim.elapsedSeconds);
          const wear = deriveSimTileWear(sim, tileIndex, lifecycle, season);
          visuals.set(cellKey, { lifecycle, wear, season });
          continue;
        }
      }
      const [wx, , wz] = gridToWorld(building.x, building.z, state.size, 0);
      const wear = deriveDefaultBuildingWear(
        state.seed,
        building.x,
        building.z,
        season,
        getWearAt(wx, wz),
        building.kind === "bridge" || building.kind === "dock"
      );
      visuals.set(cellKey, { lifecycle: "complete", wear, season });
    }
    meshLayer.setSimBuildingVisuals(visuals);
  };

  function refresh(didPlace?: { x: number; z: number }): void {
    const state = world.getState();
    plan = resolveWorld(state);
    updateWashPlan(state, plan);
    syncWorldSimVisuals(worldSim);
    meshLayer.sync(state, plan);
    life.sync(state, plan);
    const fabric = resolveFabric(state, plan);
    fabricLayer.sync(state, plan, fabric);
    atmosphere.sync(state, plan);
    rebuildWaterLayers(state);
    territoryOverlay.syncTerrain(state);
    roadWearOverlay.syncTerrain(state);
    ambientDetails.rebuild(state);
    if (didPlace) life.notifyPlacement(didPlace.x, didPlace.z);
    emitStatus();
    hoverCell = null;
    hoverCacheKey = "\u0000";
  }

  const syncWorldSimBuildings = (sim: WorldSimState): void => {
    const state = world.getState();
    const size = state.size;
    if (size <= 0) return;
    const width = Math.max(1, sim.width);
    const height = Math.max(1, sim.height);
    const worldSpan = Math.max(1, size * TILE_SIZE);
    const halfSpan = worldSpan * 0.5;
    const offset = ((size - 1) * TILE_SIZE) / 2;

    for (let idx = 0; idx < sim.tiles.length; idx += 1) {
      const tile = sim.tiles[idx]!;
      const binding = realizedWorldSimBuildings.get(idx);
      if (binding) {
        // Player-erased plots drop their binding so an active sim building can
        // be raised again; ruins keep their standing block/visual state.
        if (world.getHeight(binding.x, binding.z) <= 0) {
          realizedWorldSimBuildings.delete(idx);
          simTileByCell.delete(`${binding.x},${binding.z}`);
        } else {
          continue;
        }
      }
      if (simBuildingRenderKind(tile.building) === null) continue;
      if (plan.buildings.length >= WORLD_SIM_BUILDING_CAP) continue;

      // Map the sim tile into the inhabited island interior (margin 0.66),
      // then settle on the nearest empty, non-water buildable cell.
      const targetX =
        (((tile.x + 0.5) / width) * worldSpan - halfSpan) *
        WORLD_SIM_ISLAND_MARGIN;
      const targetZ =
        (((tile.y + 0.5) / height) * worldSpan - halfSpan) *
        WORLD_SIM_ISLAND_MARGIN;
      const targetGx = THREE.MathUtils.clamp(
        Math.round((targetX + offset) / TILE_SIZE),
        0,
        size - 1
      );
      const targetGz = THREE.MathUtils.clamp(
        Math.round((targetZ + offset) / TILE_SIZE),
        0,
        size - 1
      );

      let bestX = -1;
      let bestZ = -1;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let z = 0; z < size; z += 1) {
        for (let x = 0; x < size; x += 1) {
          const cell = world.getTerrain(x, z);
          if (!cell || cell.kind === "water") continue;
          if (world.getHeight(x, z) > 0) continue;
          const dx = x - targetGx;
          const dz = z - targetGz;
          // Prefer open meadow slightly over dense trees, but allow clearing woodland.
          const treePenalty = state.trees.has(coordKey(x, z)) ? 2.5 : 0;
          const dist = dx * dx + dz * dz + treePenalty;
          if (dist < bestDist) {
            bestDist = dist;
            bestX = x;
            bestZ = z;
          }
        }
      }
      if (bestX < 0 || bestZ < 0) continue;
      if (state.trees.has(coordKey(bestX, bestZ))) {
        world.toggleTree(bestX, bestZ);
      }
      if (!world.place(bestX, bestZ)) continue;
      realizedWorldSimBuildings.set(idx, { x: bestX, z: bestZ });
      simTileByCell.set(`${bestX},${bestZ}`, idx);
      refresh({ x: bestX, z: bestZ });
    }
  };

  const screenToNdc = (clientX: number, clientY: number): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  };

  const gridOrigin = gridWorld(0, 0, GRID_SIZE, 0);
  const gridStepX = gridWorld(1, 0, GRID_SIZE, 0);
  const gridStepZ = gridWorld(0, 1, GRID_SIZE, 0);
  const stepX = (gridStepX.x - gridOrigin.x) || TILE_SIZE;
  const stepZ = (gridStepZ.z - gridOrigin.z) || TILE_SIZE;

  const hoveredCell = (): { x: number; z: number } | null => {
    if (!hoverActive) return null;
    raycaster.setFromCamera(pointerNdc, camera);
    groundPlane.constant = 0;
    if (!raycaster.ray.intersectPlane(groundPlane, rayHit)) return null;
    const gx = Math.round((rayHit.x - gridOrigin.x) / stepX);
    const gz = Math.round((rayHit.z - gridOrigin.z) / stepZ);
    if (!world.inBounds(gx, gz)) return null;
    return { x: gx, z: gz };
  };

  const computeBuildHoverLabel = (cell: { x: number; z: number }): string | null => {
    const state = world.getState();
    const terrain = state.terrain[cell.z]?.[cell.x];
    if (!terrain) return null;
    const key = coordKey(cell.x, cell.z);
    const current = state.heights.get(key) ?? 0;
    const max = terrain.kind === "water" ? MAX_WATER_HEIGHT : MAX_HEIGHT;
    if (current >= max) return null;
    const heights = new Map(state.heights);
    heights.set(key, current + 1);
    const previewPlan = resolveWorld({ ...state, heights });
    const building = previewPlan.buildings.find(
      (candidate) => candidate.x === cell.x && candidate.z === cell.z
    );
    if (!building) return null;
    return BUILDING_TITLES[building.kind];
  };

  const updateHover = (cell: { x: number; z: number } | null): void => {
    const key = cell ? `${tool}:${coordKey(cell.x, cell.z)}` : null;
    if (key === hoverCacheKey) return;
    hoverCacheKey = key;
    let next: string | null = null;
    if (cell) {
      if (tool === "build") {
        next = computeBuildHoverLabel(cell);
      } else if (tool === "land") {
        next = "Paint Meadow";
      } else if (tool === "water") {
        next = "Paint Water";
      } else {
        next = "Plant / Clear Tree";
      }
    }
    if (next !== hoverLabel) {
      hoverLabel = next;
      emitStatus();
    }
  };

  const updateGhost = (): void => {
    const cell = hoveredCell();
    hoverCell = cell;
    updateHover(cell);
    if (!cell) {
      ghost.visible = false;
      return;
    }
    const state = world.getState();
    const terrain = state.terrain[cell.z]?.[cell.x];
    if (!terrain) {
      ghost.visible = false;
      return;
    }
    const elevation = terrain.elevation ?? 0;
    const height = world.getHeight(cell.x, cell.z);
    const max = terrain.kind === "water" ? MAX_WATER_HEIGHT : MAX_HEIGHT;
    const base = gridWorld(cell.x, cell.z, GRID_SIZE, elevation);
    ghost.visible = true;
    ghost.position.set(
      base.x,
      base.y + (height + 0.5) * TILE_SIZE + TILE_SIZE * 0.02,
      base.z
    );
    if (tool === "build") {
      const canPlace = height < max;
      ghostSolidMat.color.setHex(canPlace ? 0xf8e4b0 : 0xd98f7a);
      ghostSolidMat.opacity = canPlace ? 0.22 : 0.12;
      ghostEdgesMat.color.setHex(canPlace ? 0x8a6a3c : 0x9c5a48);
    } else if (tool === "water") {
      ghostSolidMat.color.setHex(0xa9d2df);
      ghostSolidMat.opacity = 0.24;
      ghostEdgesMat.color.setHex(0x4f7f95);
    } else if (tool === "land") {
      ghostSolidMat.color.setHex(0xb9d49a);
      ghostSolidMat.opacity = 0.22;
      ghostEdgesMat.color.setHex(0x6f8a52);
    } else {
      ghostSolidMat.color.setHex(0xc7d9a0);
      ghostSolidMat.opacity = 0.22;
      ghostEdgesMat.color.setHex(0x5c7a48);
    }
  };

  const placeAt = (cell: { x: number; z: number }): void => {
    const beforeGardens = new Set(
      plan.gardens.map((garden) => `${garden.x},${garden.z}`)
    );
    if (!world.place(cell.x, cell.z)) return;
    refresh({ x: cell.x, z: cell.z });
    queueCellInfluences(cell, beforeGardens);
    const resolved = plan.buildings.find(
      (building) => building.x === cell.x && building.z === cell.z
    );
    audio.playBuild(resolved?.kind);
    persist();
  };

  const eraseAt = (cell: { x: number; z: number }): void => {
    if (life.cancelBlueprintAt(cell.x, cell.z)) {
      audio.playErase();
      return;
    }
    if (!world.erase(cell.x, cell.z)) return;
    audio.playErase();
    refresh();
    persist();
  };

  const paintAt = (
    cell: { x: number; z: number },
    kind: "meadow" | "hill" | "water"
  ): void => {
    if (!world.paintTerrain(cell.x, cell.z, kind)) return;
    audio.playBrush();
    refresh();
    persist();
  };

  const toggleTreeAt = (cell: { x: number; z: number }): void => {
    if (!world.toggleTree(cell.x, cell.z)) return;
    audio.playTree();
    refresh();
    persist();
  };

  const handlePointerDown = (event: PointerEvent): void => {
    if (activePointer) return;
    if (event.button !== 0 && event.button !== 1 && event.button !== 2) return;
    screenToNdc(event.clientX, event.clientY);
    hoverActive = true;
    activePointer = {
      id: event.pointerId,
      button: event.button,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      panning: event.button === 1,
    };
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture failures from synthetic events.
    }
  };

  const handlePointerMove = (event: PointerEvent): void => {
    screenToNdc(event.clientX, event.clientY);
    hoverActive = true;
    if (!activePointer || activePointer.id !== event.pointerId) return;
    const dx = event.clientX - activePointer.startX;
    const dy = event.clientY - activePointer.startY;
    if (!activePointer.moved && Math.hypot(dx, dy) >= CLICK_THRESHOLD_PX) {
      activePointer.moved = true;
    }
    const stepXDelta = event.clientX - activePointer.lastX;
    const stepYDelta = event.clientY - activePointer.lastY;
    activePointer.lastX = event.clientX;
    activePointer.lastY = event.clientY;
    if (!activePointer.moved) return;

    if (activePointer.panning) {
      // Middle-drag pans across the island.
      const scale = distance * 0.0016;
      const forward = new THREE.Vector3(
        panTarget.x - camera.position.x,
        0,
        panTarget.z - camera.position.z
      );
      if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
      forward.normalize();
      const right = new THREE.Vector3(-forward.z, 0, forward.x);
      panGoal.addScaledVector(right, -stepXDelta * scale);
      panGoal.addScaledVector(forward, stepYDelta * scale * 0.7);
      panGoal.x = THREE.MathUtils.clamp(panGoal.x, -panLimit, panLimit);
      panGoal.z = THREE.MathUtils.clamp(panGoal.z, -panLimit, panLimit);
    } else {
      // Left-drag or right-drag orbits.
      targetYaw -= stepXDelta * ORBIT_SPEED;
      targetPitch = THREE.MathUtils.clamp(
        targetPitch + stepYDelta * ORBIT_SPEED * 0.85,
        0.18,
        1.38
      );
    }
  };

  const trySelectCritterAtPointer = (): boolean => {
    raycaster.setFromCamera(pointerNdc, camera);
    const state = world.getState();
    const worldSize = state.size * TILE_SIZE;
    const halfSpan = worldSize * 0.5;
    const pickedId = pickNearestWorldSimAgentAlongRay(
      worldSim.agents,
      raycaster.ray.origin,
      raycaster.ray.direction,
      {
        worldSize,
        width: worldSim.width,
        height: worldSim.height,
        radius: WORLD_SIM_AGENT_PICK_RADIUS,
        sampleWorldHeight: (wx, wz) => {
          const gx = THREE.MathUtils.clamp(
            Math.floor((wx + halfSpan) / TILE_SIZE),
            0,
            state.size - 1
          );
          const gz = THREE.MathUtils.clamp(
            Math.floor((wz + halfSpan) / TILE_SIZE),
            0,
            state.size - 1
          );
          return world.getHeight(gx, gz) * 0.5;
        },
      }
    );
    if (pickedId === null) return false;
    applySelectedAgentId(pickedId);
    return true;
  };

  const tryToggleSluiceAtPointer = (): boolean => {
    const interactiveMeshes = sluiceMachinery.getInteractiveMeshes();
    if (interactiveMeshes.length === 0) return false;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(interactiveMeshes, false);
    for (let i = 0; i < hits.length; i += 1) {
      const hit = hits[i]!;
      const millId = hit.object.userData.sluiceMillId;
      if (typeof millId !== "string") continue;
      const nextOpen = sluiceMachinery.toggleAt(millId);
      if (nextOpen === null) continue;
      const mill = plan.buildings.find((building) => building.id === millId);
      let gx = mill?.x;
      let gz = mill?.z;
      let elevation = mill?.baseElevation ?? 0;
      if (gx === undefined || gz === undefined) {
        const match = /-(\d+)-(\d+)$/.exec(millId);
        if (match) {
          gx = Number(match[1]);
          gz = Number(match[2]);
          elevation = 0;
        }
      }
      if (gx !== undefined && gz !== undefined) {
        const state = world.getState();
        const [worldX, , worldZ] = gridToWorld(gx, gz, state.size, elevation);
        queueInfluenceAction(
          nextOpen ? "none" : "sluice_closed",
          worldX,
          worldZ,
          state.size * TILE_SIZE
        );
      }
      return true;
    }
    return false;
  };

  const finishPointer = (event: PointerEvent, cancelled: boolean): void => {
    if (!activePointer || activePointer.id !== event.pointerId) return;
    const pointer = activePointer;
    activePointer = null;
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release failures.
    }
    if (cancelled || pointer.moved) return;

    screenToNdc(event.clientX, event.clientY);
    // Critters are clickable before tool actions so an inspector click never
    // paints or builds underneath the selected villager.
    if (pointer.button === 0 && trySelectCritterAtPointer()) return;

    // Sluice gates are interactive scene props and consume the click before
    // it falls through to terrain painting/building.
    if (pointer.button === 0 && tryToggleSluiceAtPointer()) return;

    // Clicking empty ground clears the mind-lens selection.
    if (selectedAgentId !== null) applySelectedAgentId(null);

    const cell = hoveredCell() ?? hoverCell;
    if (!cell) return;

    if (tool === "build") {
      if (pointer.button === 0) {
        if (event.shiftKey) {
          eraseAt(cell);
        } else {
          placeAt(cell);
        }
      } else if (pointer.button === 2) {
        eraseAt(cell);
      }
      return;
    }

    if (pointer.button === 0) {
      if (tool === "land") {
        paintAt(cell, "meadow");
      } else if (tool === "water") {
        paintAt(cell, "water");
      } else {
        toggleTreeAt(cell);
      }
    } else if (pointer.button === 2 && tool === "land") {
      paintAt(cell, "hill");
    }
  };

  const handlePointerUp = (event: PointerEvent): void => {
    finishPointer(event, false);
  };

  const handlePointerCancel = (event: PointerEvent): void => {
    finishPointer(event, true);
  };

  const handlePointerLeave = (): void => {
    if (!activePointer) {
      hoverActive = false;
      pointerNdc.set(0, 0);
      ghost.visible = false;
      hoverCell = null;
      updateHover(null);
    }
  };

  const handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    targetDistance = THREE.MathUtils.clamp(
      targetDistance * Math.exp(event.deltaY * ZOOM_SPEED),
      minDistance,
      maxDistance
    );
  };

  const handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  const handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    if (event.key === "Escape" && selectedAgentId !== null) {
      event.preventDefault();
      applySelectedAgentId(null);
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) {
        api.redo();
      } else {
        api.undo();
      }
    }
  };

  canvas.addEventListener("pointerdown", handlePointerDown);
  canvas.addEventListener("pointermove", handlePointerMove);
  canvas.addEventListener("pointerup", handlePointerUp);
  canvas.addEventListener("pointercancel", handlePointerCancel);
  canvas.addEventListener("pointerleave", handlePointerLeave);
  canvas.addEventListener("wheel", handleWheel, { passive: false });
  canvas.addEventListener("contextmenu", handleContextMenu);
  window.addEventListener("keydown", handleKeyDown);

  // --- Resize --------------------------------------------------------------
  const resize = (): void => {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width || canvas.clientWidth || window.innerWidth));
    const height = Math.max(
      1,
      Math.floor(rect.height || canvas.clientHeight || window.innerHeight)
    );
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    composer.setSize(width, height, pixelRatio);
  };
  const resizeObserver =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => resize())
      : null;
  resizeObserver?.observe(canvas);
  window.addEventListener("resize", resize);
  resize();

  // --- Initial sync --------------------------------------------------------
  const initialState = world.getState();
  updateWashPlan(initialState, plan);
  meshLayer.setSeason(worldSim.season);
  syncWorldSimVisuals(worldSim);
  meshLayer.sync(initialState, plan);
  life.sync(initialState, plan);
  fabricLayer.sync(initialState, plan, resolveFabric(initialState, plan));
  atmosphere.sync(initialState, plan);
  rebuildWaterLayers(initialState);
  territoryOverlay.syncTerrain(initialState);
  roadWearOverlay.syncTerrain(initialState);
  roadWearOverlay.syncWorldSimWear(worldSim);
  roadWearOverlay.update(0, worldSim.season);
  territoryOverlay.update(worldSim, 0, {
    selectedAgentId,
    trustLensEnabled,
  });

  // Emit initial status only after the API exists so callers can rely on it.
  let rafId = 0;
  let disposed = false;
  let lastTime = performance.now();
  let elapsed = 0;
  let lastWorldStatusAt = -1;

  const tick = (now: number): void => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
    lastTime = now;
    elapsed += dt;

    // Damped camera.
    const damp = 1 - Math.exp(-dt * 10);
    yaw += (targetYaw - yaw) * damp;
    pitch += (targetPitch - pitch) * damp;
    distance += (targetDistance - distance) * damp;
    panTarget.lerp(panGoal, 1 - Math.exp(-dt * 9));
    applyCamera();

    // Dusk transition: atmosphere drives one shared dusk clock for paper,
    // fog, light, wash shader, fabric and critters.
    atmosphere.update(dt, elapsed, dusk, worldSim.season);
    const duskAmount = atmosphere.duskFactor;
    const seasonBlend = 1 - Math.exp(-dt * SEASON_BLEND_RATE);
    setSeasonTarget(worldSim.season);
    seasonBg.lerp(seasonTargetBg, seasonBlend);
    seasonSun.lerp(seasonTargetSun, seasonBlend);
    seasonHemiSky.lerp(seasonTargetHemiSky, seasonBlend);
    seasonFogNear = THREE.MathUtils.lerp(
      seasonFogNear,
      seasonTargetFogNear,
      seasonBlend
    );
    seasonFogFar = THREE.MathUtils.lerp(
      seasonFogFar,
      seasonTargetFogFar,
      seasonBlend
    );
    seasonWetness = THREE.MathUtils.lerp(
      seasonWetness,
      seasonTargetWetness,
      seasonBlend
    );
    const background = scene.background as THREE.Color;
    background.copy(seasonBg).lerp(DUSK_BG, duskAmount);
    if (scene.fog) {
      const fog = scene.fog as THREE.Fog;
      fog.color.copy(background);
      fog.near = seasonFogNear;
      fog.far = seasonFogFar;
    }
    washUniforms.uDusk.value = duskAmount;
    washUniforms.uTime.value = elapsed;
    washUniforms.uPaperColor.value.copy(background);
    sunLight.color.copy(seasonSun).lerp(DUSK_SUN, duskAmount);
    sunLight.intensity = THREE.MathUtils.lerp(1.55, 0.62, duskAmount);
    hemiLight.color.copy(seasonHemiSky).lerp(DUSK_HEMI_SKY, duskAmount);
    hemiLight.groundColor
      .copy(DAY_HEMI_GROUND)
      .lerp(DUSK_HEMI_GROUND, duskAmount);
    hemiLight.intensity = THREE.MathUtils.lerp(1.15, 0.6, duskAmount);
    highWaterBleed.setWetness(seasonWetness);

    updateGhost();
    meshLayer.setSeason(worldSim.season);
    meshLayer.update(dt, elapsed, dusk);
    fabricLayer.update(
      dt,
      elapsed,
      atmosphere.duskFactor,
      atmosphere.wind
    );
    sluiceMachinery.update(dt, 0.5);
    highWaterBleed.update(dt, elapsed);

    const simDt = simSpeed > 0 ? dt * simSpeed : 0;
    const hadActions = pendingActions.length > 0;
    if (simDt > 0 || hadActions) {
      worldSim = stepWorldSim(worldSim, simDt, pendingActions);
      pendingActions.length = 0;
      roadWearOverlay.syncWorldSimWear(worldSim);
      life.syncWorldSimAgents(worldSim);
      syncWorldSimBuildings(worldSim);
      // React status only needs HUD cadence, not a re-render every frame.
      if (hadActions || elapsed - lastWorldStatusAt >= 0.25) {
        lastWorldStatusAt = elapsed;
        syncWorldSimVisuals(worldSim);
        emitStatus();
      }
    }
    territoryOverlay.update(worldSim, dt, {
      selectedAgentId,
      trustLensEnabled,
    });

    stepWearDecay(simSpeed > 0 ? dt : 0);
    life.update(
      simSpeed > 0 ? dt * territoryVillagerPace(simSpeed) : 0,
      elapsed,
      atmosphere.duskFactor
    );
    roadWearOverlay.update(dt, worldSim.season);
    ambientDetails.update(dt, elapsed, atmosphere.duskFactor);
    composer.render(duskAmount, elapsed);
  };

  updateStatus();
  applyCamera();
  rafId = requestAnimationFrame(tick);

  const resetWorldSim = (
    westSpecies: VillagerSpecies = worldSim.westSpecies,
    eastSpecies: VillagerSpecies = worldSim.eastSpecies
  ): void => {
    worldSim = createWorldSim({ seed: 42, westSpecies, eastSpecies });
    selectedAgentId = null;
    pendingActions.length = 0;
    realizedWorldSimBuildings.clear();
    simTileByCell.clear();
    meshLayer.setSeason(worldSim.season);
    syncWorldSimVisuals(worldSim);
    roadWearOverlay.syncWorldSimWear(worldSim);
    roadWearOverlay.update(0, worldSim.season);
    territoryOverlay.reset(worldSim);
  };

  let devInspect: (() => VillageSceneInspection) | null = null;
  const api: VillageSceneApi = {
    undo(): void {
      if (life.cancelActiveBlueprint()) {
        refresh();
        return;
      }
      if (!world.undo()) return;
      refresh();
      persist();
    },
    redo(): void {
      if (!world.redo()) return;
      refresh();
      persist();
    },
    reset(): void {
      const nextSeed = Math.floor(Math.random() * 900000) + 1000;
      world = createVillageWorld(nextSeed);
      resetWorldSim();
      refresh();
      persist();
    },
    setDusk(nextDusk: boolean): void {
      if (dusk === nextDusk) return;
      dusk = nextDusk;
      updateStatus();
    },
    setTool(nextTool: VillageTool): void {
      if (tool === nextTool) return;
      tool = nextTool;
      hoverCacheKey = "\u0000";
      if (hoverCell) {
        updateHover(hoverCell);
      } else {
        hoverLabel = null;
      }
      emitStatus();
    },
    toggleMute(): boolean {
      const nextMuted = !audio.isMuted();
      audio.setMuted(nextMuted);
      emitStatus();
      return nextMuted;
    },
    capturePostcard(): boolean {
      composer.render(atmosphere.duskFactor, elapsed);
      const result = downloadPostcard(renderer.domElement);
      audio.playPostcard();
      return result;
    },
    setPersonalityPreset(
      nextPreset: CohortPresetId
    ): VillagePersonalitySummary {
      const summary = life.setPersonalityPreset(nextPreset);
      emitStatus();
      return summary;
    },
    getPersonalitySummary(): VillagePersonalitySummary {
      return life.getPersonalitySummary();
    },
    setSimSpeed(nextSpeed: SimSpeed): void {
      if (!isSimSpeed(nextSpeed) || simSpeed === nextSpeed) return;
      simSpeed = nextSpeed;
      emitStatus();
    },
    resetTerritory(
      west?: VillagerSpecies,
      east?: VillagerSpecies
    ): void {
      resetWorldSim(west ?? worldSim.westSpecies, east ?? worldSim.eastSpecies);
      emitStatus();
    },
    selectAgent(id: string | null, focus = false): void {
      if (id === null) {
        applySelectedAgentId(null);
        return;
      }
      const agent = worldSim.agents.find((entry) => entry.id === id);
      applySelectedAgentId(agent ? agent.id : null);
      if (agent && focus) {
        const pos = worldSimAgentWorldPosition(agent.x, agent.y, {
          worldSize: world.getState().size * TILE_SIZE,
          width: worldSim.width,
          height: worldSim.height,
        });
        panGoal.x = THREE.MathUtils.clamp(pos.x, -panLimit, panLimit);
        panGoal.z = THREE.MathUtils.clamp(pos.z, -panLimit, panLimit);
      }
    },
    setTrustLensEnabled(enabled: boolean): void {
      if (trustLensEnabled === enabled) return;
      trustLensEnabled = enabled;
      emitStatus();
    },
    triggerShock(shock: WorldSimShockKind): void {
      pendingActions.push({ type: "trigger_shock", shock });
      worldSim = stepWorldSim(worldSim, 0, pendingActions);
      pendingActions.length = 0;
      roadWearOverlay.syncWorldSimWear(worldSim);
      life.syncWorldSimAgents(worldSim);
      syncWorldSimBuildings(worldSim);
      syncWorldSimVisuals(worldSim);
      territoryOverlay.update(worldSim, 0, {
        selectedAgentId,
        trustLensEnabled,
      });
      emitStatus();
    },
    inspect(): VillageSceneInspection {
      const info = renderer.info;
      return {
        ...inspectVillageSnapshot(world.getState(), worldSim, {
          cohort: life.getPersonalitySummary().preset,
          canUndo: world.canUndo(),
          canRedo: world.canRedo(),
        }),
        live: true,
        dusk,
        simSpeed,
        tool,
        renderer: {
          drawCalls: info.render.calls,
          triangles: info.render.triangles,
          geometries: info.memory.geometries,
          textures: info.memory.textures,
        },
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      const inspectWindow = window as Window & {
        __villageInspect?: () => VillageSceneInspection;
      };
      if (inspectWindow.__villageInspect === devInspect) {
        delete inspectWindow.__villageInspect;
      }

      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", handlePointerUp);
      canvas.removeEventListener("pointercancel", handlePointerCancel);
      canvas.removeEventListener("pointerleave", handlePointerLeave);
      canvas.removeEventListener("wheel", handleWheel);
      canvas.removeEventListener("contextmenu", handleContextMenu);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", resize);
      resizeObserver?.disconnect();

      meshLayer.dispose();
      territoryOverlay.dispose();
      roadWearOverlay.dispose();
      sluiceMachinery.dispose();
      highWaterBleed.dispose();
      ambientDetails.dispose();
      life.dispose();
      fabricLayer.dispose();
      atmosphere.dispose();
      audio.dispose();
      disposeObject(scene);
      composer.dispose();
      disposeWashResources();
      renderer.dispose();
    },
  };

  if (process.env.NODE_ENV !== "production") {
    devInspect = () => api.inspect();
    (
      window as Window & {
        __villageInspect?: () => VillageSceneInspection;
      }
    ).__villageInspect = devInspect;
  }

  return api;
}
