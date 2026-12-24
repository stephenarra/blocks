/**
 * Plain Three.js scene controller for the live `/village` settlement.
 *
 * Reuses the authored island mesh layer, open-sea backdrop, watercolor post
 * stack, fabric/atmosphere layers, camera framing and resident critter rigs.
 * Simulation outcomes are read exclusively from core observation surfaced
 * through `runtime`: this controller renders movement, work and cargo,
 * sends place edits through the runtime, and never advances production or
 * writes cargo/work credits itself.
 */

import * as THREE from "three";

import {
  isCompactVillageViewport,
  resolveCameraFocusPreset,
  resolveVillagePixelRatio,
  resolveVillageViewInsets,
  resolveViewOffsetY,
  type VillageViewInsets,
} from "./cameraFocus";
import {
  applyVillageOrbitDelta,
  applyVillagePanDelta,
  applyVillagePinchZoom,
  applyVillageWheelZoom,
  beginVillagePointer,
  createVillageGestureState,
  endVillagePointer,
  moveVillagePointer,
} from "./cameraGestures";
import { createAtmosphereLayer, type AtmosphereLayer } from "./atmosphere";
import {
  TILE_SIZE,
  createTerrainHeightSampler,
  createVillageMeshLayer,
  gridToWorld,
} from "./buildings";
import { createCoastBackdropLayer, type CoastBackdropLayer } from "./coastBackdrop";
import { createCritterRig, type CritterLoad, type CritterRig } from "./critters/critters";
import { createFabricLayer, type FabricLayer } from "./fabricRenderer";
import { createMacroEventsController } from "./macroEventsController";
import { resolveFabric } from "./fabric";
import { createCliffsideFeaturesLayer, type CliffsideFeaturesLayer } from "./cliffsideFeatures";
import { createVillageMaterialKit, type VillageMaterialKit } from "./kit";
import { addDryStoneWall } from "./parts";
import { createSketchBox, createSketchCylinder } from "./sketchGeometry";
import {
  classifyLiveVisibility,
  type LiveEvidenceCamera,
  type LiveEvidenceIdentity,
  type LiveEvidenceOcclusion,
  type LiveSceneVisibilityInspection,
  type LiveSubjectVisibilityEvidence,
} from "./liveEvidence";
import {
  DEFAULT_VILLAGE_LAYOUT_ID,
  villageLayoutLabel,
} from "./layouts";
import { resolvePlaceBackdrop } from "./villageEnvironment";
import {
  DEFAULT_VILLAGE_TOOL,
  countVillageWalkingResidents,
  storybookVillageWorkLabel,
  villageHudBuildingTowardLabel,
} from "./villageHudModel";
import { activityHeadlineFromResidents } from "./presentationFidelity";
import { createVillagePerfRecorder, type VillagePerfSnapshot } from "./perf";
import {
  createVillageMoodSample,
  sampleVillageMood,
} from "./mood";
import { PAPER_COLOR, disposeWashResources, washUniforms } from "./paint";
import {
  deriveVillagePresentation,
  type VillageTimeOfDay,
} from "./presentationCalendar";
import {
  VILLAGE_RIM_END,
  VILLAGE_RIM_START,
  createWatercolorComposer,
  type WatercolorComposer,
} from "./postprocess";
import type { VillagePlan } from "./resolve";
import {
  createVillageRuntime,
  observeRuntimeWorldBeats,
  VILLAGE_FIXED_STEP_SECONDS,
} from "./runtime";
import {
  collectVillageChannelPlacements,
  collectVillageChannelWorks,
  collectVillageWallSegments,
  describeVillageProjectMarker,
  filterVillageTrails,
  resolveVillageScenePlan,
} from "./scenePlan";
import {
  findBridgePlacementAtCell,
  findPlacementAtCell,
} from "./placements";
import type { VillageLayoutId } from "./layouts";
import {
  VILLAGE_OFFSET_BLEND_RATE,
  computeVillageLaneOffset,
  computeVillageSlotOffset,
  type VillageVisualOffset,
} from "./movement";
import {
  blendVillageGridPosition,
  movingResidentGridTarget,
  villageResidentSurfaceHeight,
} from "./residentMotion";
import type {
  VillageCell,
  VillageChannelView,
  VillageChannelWorkView,
  VillageFallowView,
  VillageLandHistoryView,
  VillageObservationView,
  VillageOpportunityView,
  VillagePaintKind,
  VillagePlacementPreview,
  VillageResidentView,
  VillageRuntime,
  VillageSimSpeed,
  VillageTool,
  VillageTrailView,
} from "./sceneTypes";
import { isVillagePlayerStructureTool, isVillageSimSpeed } from "./sceneTypes";
import {
  BRIDGE_DECK_Y,
  CHANNEL_EARTH_LIFT,
  CHANNEL_INDICES_PER_CELL,
  CHANNEL_VERTS_PER_CELL,
  CHANNEL_WATER_LIFT,
  DAY_FOG_FAR,
  DAY_FOG_NEAR,
  EMPTY_PROJECTS,
  FALLOW_PATCH_LIFT,
  FALLOW_TUFTS_PER_SITE,
  MAX_CHANNEL_CELLS,
  MAX_FALLOW_SITES,
  MAX_TRAIL_SEGMENTS,
  PROJECT_MARKER_SURFACE_OFFSET,
  PROJECT_SUPPORT_STONE_OFFSETS,
  STATUS_CADENCE_SECONDS,
  TRAIL_INDICES_PER_SEGMENT,
  TRAIL_SURFACE_LIFT,
  TRAIL_VERTS_PER_SEGMENT,
  VILLAGE_TRADE_BY_PLACEMENT_KIND,
  bridgeCellFromObservation,
  hashChannelRecords,
  hashId,
  hashMix,
  hashMixCell,
  hashMixString,
  isDescendantOf,
  isObjectEffectivelyVisible,
  isOccluderCandidate,
  placementRotation,
  structureToolLabel,
} from "./sceneHelpers";
import { VILLAGE_STRUCTURE_DEFINITIONS } from "./placements";
import type { StructurePlacementKind } from "./placements";
import { GRID_SIZE, MAX_HEIGHT, MAX_WATER_HEIGHT, coordKey, type VillageWorldState } from "./world";

export type {
  VillageCell,
  VillageSimSpeed,
  VillageTool,
} from "./sceneTypes";
export { isVillageSimSpeed } from "./sceneTypes";

export interface VillageSceneStatus {
  seed: number;
  preset: string;
  layoutLabel: string;
  /** Seed-derived visible shortage for non-baseline Cliffside Harbor seeds. */
  shortageArchetype: string | null;
  /** Short HUD label for the visible shortage, or null on seed 42. */
  shortageLabel: string | null;
  simTime: number;
  simSpeed: VillageSimSpeed;
  tool: VillageTool;
  hudHidden: boolean;
  ecosystem: boolean;
  landscape: boolean;
  emergent: boolean;
  bridgeOpen: boolean;
  bridgeCell: VillageCell | null;
  canUndo: boolean;
  canRedo: boolean;
  /** Total visible residents, including those currently walking. */
  residentCount: number;
  /** Residents currently walking/transiting. */
  walkingCount: number;
  censusPopulation: number;
  trades: readonly string[];
  carryingCount: number;
  deliveries: number;
  workLabel: string | null;
  /** Resident activity phrase from task/trace (HUD narrator). */
  activityHeadline: string | null;
  graphSummary: string;
  hoverLabel: string | null;
  /** Almanac season from the presentation calendar (sim elapsed time). */
  presentationSeasonLabel: string;
  /** Dawn / Day / Dusk / Night from the presentation calendar. */
  presentationDayPhase: string;
  /** Active visual time-of-day preset. */
  presentationTimeOfDay: VillageTimeOfDay;
  /** Whether seasons automatically progress with simulation time. */
  autoAdvanceSeasons: boolean;
  /** Eased 0..1 dusk amount driving post and paper overlay. */
  presentationDusk: number;
}

export interface VillageSceneInspectOptions {
  visibility?: boolean;
}

export interface VillageRenderedResident {
  id: string;
  name: string;
  species: string;
  x: number;
  y: number;
  z: number;
  gridX: number;
  gridZ: number;
  yaw: number;
  moving: boolean;
  activity: VillageResidentView["activity"];
  occupancy: VillageResidentView["occupancy"];
  cargo: CritterLoad;
  cargoLabel: string;
  cargoAmount: number;
  gesture: string;
  workSiteId: string | null;
  workAction: string | null;
  workProgress: number | null;
  onBridge: boolean;
  waiting: boolean;
  watering: boolean;
  carryingWater: boolean;
  pailPose: "carry" | "pour" | null;
  pailVisible: boolean;
  visible: boolean;
}

export interface VillageSceneInspection {
  mode: "village";
  live: true;
  seed: number;
  preset: string;
  shortageArchetype: string | null;
  shortageLabel: string | null;
  layout: string;
  simTime: number;
  simSpeed: VillageSimSpeed;
  tool: VillageTool;
  hudHidden: boolean;
  ecosystem: boolean;
  landscape: boolean;
  emergent: boolean;
  bridgeOpen: boolean;
  bridgeCell: VillageCell | null;
  graph: VillageObservationView["graph"];
  bridges: VillageObservationView["graph"]["bridges"];
  observation: {
    timeSeconds: number;
    deliveries: number;
    cargo: VillageObservationView["cargo"];
    production: Record<string, number>;
    workSites: VillageObservationView["workSites"];
    opportunities: VillageObservationView["opportunities"];
    landHistory: VillageObservationView["landHistory"];
    residents: VillageResidentView[];
    graph: VillageObservationView["graph"];
    core: unknown;
  };
  residents: VillageResidentView[];
  workSites: VillageObservationView["workSites"];
  opportunities: VillageObservationView["opportunities"];
  workLabel: string | null;
  production: Record<string, number>;
  deliveries: number;
  place: {
    v: 1;
    seed: number;
    preset: string;
    heights: Record<string, number>;
    trees: string[];
    bridges: VillageObservationView["graph"]["bridges"];
    placements?: readonly unknown[];
    revision?: number;
    appliedCompletionIds?: string[];
    suppressedCrossingIds?: string[];
    suppressedStructureIds?: string[];
  };
  renderedResidents: VillageRenderedResident[];
  camera: LiveEvidenceCamera;
  visibility: LiveSceneVisibilityInspection;
  renderer: {
    drawCalls: number;
    triangles: number;
    geometries: number;
    textures: number;
    programs: number;
  };
  /** Live landscape presentation summary (trails, fallow, irrigation). */
  landHistory: VillageLandHistoryView;
  channels: VillageChannelView[];
  channelWorks: VillageChannelWorkView[];
  wateringResidentIds: string[];
  canvas: { width: number; height: number };
  core: unknown;
  /** On-demand rolling frame/phase/renderer snapshot from `perf.ts`. */
  perf: VillagePerfSnapshot;
}

export interface VillageSceneApi {
  setSimSpeed(speed: VillageSimSpeed): void;
  setTool(tool: VillageTool): void;
  setHudHidden(hidden: boolean): void;
  setTimeOfDay(timeOfDay: VillageTimeOfDay): void;
  setAutoAdvanceSeasons(enabled: boolean): void;
  focusOverview(): void;
  undo(): void;
  redo(): void;
  damageBridge(cell: VillageCell): boolean;
  demolishBridge(cell: VillageCell): boolean;
  paintTerrain(cell: VillageCell, kind: VillagePaintKind): boolean;
  inspect(options?: VillageSceneInspectOptions): VillageSceneInspection;
  dispose(): void;
}

export interface VillageSceneOptions {
  seed?: number;
  layout?: VillageLayoutId;
  /** Live village defaults to `living`; harnesses may pass `logistics-only`. */
  simProfile?: import("./livingVillageProfile").VillageSimProfile;
  /** @deprecated Prefer `simProfile`. */
  ecosystem?: boolean;
  landscape?: boolean;
  emergent?: boolean;
  hudHidden?: boolean;
  /** Locks visual season (`bloom` | `high_water` | `winter`); sim calendar still advances dusk. */
  seasonOverride?: import("./seasonVisuals").VillageSeason | null;
  onStatus: (status: VillageSceneStatus) => void;
  /** Fires after the first scenery sync and frame are on screen. */
  onReady?: () => void;
}

const paperBgColor = new THREE.Color(PAPER_COLOR);
const paperFogColor = new THREE.Color(PAPER_COLOR);

interface OpportunityMarkerRecord {
  root: THREE.Group;
  markerType: "crossing" | "project";
  deck: THREE.Mesh | null;
  postA: THREE.Mesh | null;
  postB: THREE.Mesh | null;
  stakes: THREE.Mesh[];
  supportStones: THREE.Mesh[];
  claimStone: THREE.Mesh | null;
  cloth: THREE.Mesh | null;
  progressStones: THREE.Mesh[];
  seenGeneration: number;
}

function disposeMarkerRecordGeometry(record: OpportunityMarkerRecord): void {
  // Marker geometries/materials are shared scene-wide and disposed once with
  // the marker layer; records only detach from the marker root.
  record.root.removeFromParent();
}

interface ResidentRigRecord {
  id: string;
  rig: CritterRig;
  root: THREE.Group;
  pail: THREE.Mesh;
  pailVisible: boolean;
  walkPhase: number;
  lastGridX: number;
  lastGridZ: number;
  load: CritterLoad;
  gesture: string;
  lastObs: VillageResidentView | null;
  visualOffsetX: number;
  visualOffsetZ: number;
  offsetInitialized: boolean;
  displayGridX: number;
  displayGridZ: number;
  displayGridInitialized: boolean;
}

function disposeRigRecord(record: ResidentRigRecord): void {
  record.pail.removeFromParent();
  record.rig.dispose();
  record.root.removeFromParent();
  record.root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
  });
}

export async function mountVillageScene(
  canvas: HTMLCanvasElement,
  options: VillageSceneOptions
): Promise<VillageSceneApi> {
  const { yieldToMain } = await import("./yieldToMain");
  await yieldToMain();
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new THREE.Scene();
  scene.background = paperBgColor.clone();
  scene.fog = new THREE.Fog(PAPER_COLOR, DAY_FOG_NEAR, DAY_FOG_FAR);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 240);
  const composer: WatercolorComposer = createWatercolorComposer(renderer, scene, camera);
  const perf = createVillagePerfRecorder();
  const perfPhases = {
    begin: (name: string): void => perf.begin(name),
    end: (name: string): void => perf.end(name),
  };

  const hemiLight = new THREE.HemisphereLight(0xfffaf0, 0xd9c9a8, 1.15);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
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

  await yieldToMain();

  const runtime: VillageRuntime = createVillageRuntime({
    seed: options.seed,
    layout: options.layout,
    simProfile: options.simProfile,
    ecosystem: options.ecosystem,
    landscape: options.landscape,
    emergent: options.emergent,
  });
  const ecosystemEnabled = runtime.getEcosystemEnabled?.() ?? true;
  const landscapeEnabled = runtime.getLandscapeEnabled?.() ?? true;
  const emergentEnabled = runtime.getEmergentEnabled?.() ?? true;

  await yieldToMain();

  const meshLayer = createVillageMeshLayer();
  scene.add(meshLayer.group);
  const fabricLayer: FabricLayer = createFabricLayer();
  scene.add(fabricLayer.group);
  const atmosphere: AtmosphereLayer = createAtmosphereLayer(
    runtime.getWorldState().size
  );
  scene.add(atmosphere.group);
  const coastBackdrop: CoastBackdropLayer = createCoastBackdropLayer();
  scene.add(coastBackdrop.group);
  const cliffsideFeatures: CliffsideFeaturesLayer = createCliffsideFeaturesLayer();
  scene.add(cliffsideFeatures.group);

  // Painted 3D trade boat driven by deterministic world beats (`tradeBoat.phase`).
  const tradeBoatGroup = new THREE.Group();
  tradeBoatGroup.name = "village-trade-boat";
  const tradeBoatHullGeo = createSketchBox(1.5, 0.38, 0.72);
  const tradeBoatHullMat = new THREE.MeshStandardMaterial({
    color: 0x7c5438,
    roughness: 0.85,
  });
  const tradeBoatHull = new THREE.Mesh(tradeBoatHullGeo, tradeBoatHullMat);
  tradeBoatHull.position.y = 0.08;
  tradeBoatHull.castShadow = true;
  tradeBoatHull.receiveShadow = true;
  tradeBoatGroup.add(tradeBoatHull);

  const tradeBoatMastGeo = createSketchCylinder(0.035, 0.045, 1.35, 7, 102);
  const tradeBoatMastMat = new THREE.MeshStandardMaterial({
    color: 0x5c3e28,
    roughness: 0.9,
  });
  const tradeBoatMast = new THREE.Mesh(tradeBoatMastGeo, tradeBoatMastMat);
  tradeBoatMast.position.set(0.05, 0.78, 0);
  tradeBoatGroup.add(tradeBoatMast);

  const tradeBoatSailGeo = createSketchBox(0.05, 0.9, 0.85);
  const tradeBoatSailMat = new THREE.MeshStandardMaterial({
    color: 0xf4ebd6,
    roughness: 0.82,
  });
  const tradeBoatSail = new THREE.Mesh(tradeBoatSailGeo, tradeBoatSailMat);
  tradeBoatSail.position.set(0.14, 0.9, 0);
  tradeBoatSail.rotation.y = 0.28;
  tradeBoatSail.castShadow = true;
  tradeBoatGroup.add(tradeBoatSail);

  const tradeBoatLanternGeo = new THREE.SphereGeometry(0.08, 8, 8);
  const tradeBoatLanternMat = new THREE.MeshStandardMaterial({
    color: 0xffd27a,
    emissive: 0xffa838,
    emissiveIntensity: 0.8,
    roughness: 0.4,
  });
  const tradeBoatLantern = new THREE.Mesh(
    tradeBoatLanternGeo,
    tradeBoatLanternMat
  );
  tradeBoatLantern.position.set(0.66, 0.42, 0);
  tradeBoatGroup.add(tradeBoatLantern);

  const tradeBoatDockedPos = new THREE.Vector3(6.8, -0.05, 10.6);
  const tradeBoatAwayPos = new THREE.Vector3(17.5, -0.05, 16.0);
  tradeBoatGroup.position.copy(tradeBoatAwayPos);
  tradeBoatGroup.rotation.y = -0.35;
  scene.add(tradeBoatGroup);
  let tradeBoatProgress = 0;
  const residentsRoot = new THREE.Group();
  residentsRoot.name = "village-residents";
  scene.add(residentsRoot);
  const pailGeo = new THREE.CylinderGeometry(0.055, 0.04, 0.085, 10, 1, false);
  const pailMat = new THREE.MeshStandardMaterial({
    color: 0x86a6b6,
    roughness: 0.58,
    metalness: 0.12,
  });

  const ghost = new THREE.Group();
  ghost.visible = false;
  const ghostGeo = new THREE.BoxGeometry(TILE_SIZE * 0.9, TILE_SIZE * 0.9, TILE_SIZE * 0.9);
  const ghostSolidMat = new THREE.MeshBasicMaterial({
    color: 0xf8e4b0,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  ghost.add(new THREE.Mesh(ghostGeo, ghostSolidMat));
  const ghostEdgesMat = new THREE.LineBasicMaterial({
    color: 0x8a6a3c,
    transparent: true,
    opacity: 0.85,
  });
  ghost.add(new THREE.LineSegments(new THREE.EdgesGeometry(ghostGeo), ghostEdgesMat));
  scene.add(ghost);

  // Authoritative project markers. Crossing proposals reuse the existing
  // construction lifecycle (deck + end posts); non-crossing ecosystem
  // proposals draw subdued resident proposal stakes, support stones, a claim
  // stone and material/build progress read directly from core observation.
  // Geometry/materials are shared scene-wide and cleared when a project is
  // canceled, completed or removed from the compiled opportunity set.
  const opportunityRoot = new THREE.Group();
  opportunityRoot.name = "village-opportunities";
  scene.add(opportunityRoot);
  const opportunityDeckGeo = new THREE.BoxGeometry(
    TILE_SIZE * 0.48,
    TILE_SIZE * 0.06,
    TILE_SIZE * 0.9
  );
  const opportunityPostGeo = new THREE.BoxGeometry(
    TILE_SIZE * 0.08,
    TILE_SIZE * 0.46,
    TILE_SIZE * 0.08
  );
  const opportunityDeckMat = new THREE.MeshStandardMaterial({
    color: 0xb8844e,
    roughness: 0.85,
    metalness: 0,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const opportunityPostMat = new THREE.MeshStandardMaterial({
    color: 0x86613e,
    roughness: 0.9,
    metalness: 0,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const projectStakeGeo = createSketchBox(0.045, TILE_SIZE * 0.24, 0.045, {
    seed: 31,
    amplitude: 0.003,
    frequency: 4,
    widthSegments: 1,
    heightSegments: 4,
    depthSegments: 1,
    lockBottom: true,
  });
  const projectStoneGeo = createSketchBox(0.13, 0.06, 0.1, {
    seed: 37,
    amplitude: 0.004,
    frequency: 4,
    widthSegments: 2,
    heightSegments: 2,
    depthSegments: 2,
    batter: 0.08,
    lockBottom: true,
  });
  const projectSupportGeo = createSketchBox(0.095, 0.045, 0.08, {
    seed: 41,
    amplitude: 0.003,
    frequency: 4,
    widthSegments: 2,
    heightSegments: 2,
    depthSegments: 2,
    lockBottom: true,
  });
  const projectProgressGeo = createSketchBox(
    TILE_SIZE * 0.16,
    TILE_SIZE * 0.09,
    TILE_SIZE * 0.24,
    {
      seed: 43,
      amplitude: 0.005,
      frequency: 4,
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
      lockBottom: true,
    }
  );
  const projectClothGeo = createSketchBox(0.085, 0.075, 0.012, {
    seed: 47,
    amplitude: 0.002,
    frequency: 4,
    widthSegments: 2,
    heightSegments: 2,
    depthSegments: 1,
    lockBottom: false,
  });
  const projectStakeMat = new THREE.MeshStandardMaterial({
    color: 0x8c6a47,
    roughness: 0.92,
    metalness: 0,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const projectSupportMat = new THREE.MeshStandardMaterial({
    color: 0xa9a18d,
    roughness: 0.94,
    metalness: 0,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const projectClaimMat = new THREE.MeshStandardMaterial({
    color: 0xe7dcc4,
    roughness: 0.9,
    metalness: 0,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const projectProgressMat = new THREE.MeshStandardMaterial({
    color: 0xb78454,
    roughness: 0.88,
    metalness: 0,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const projectClothMat = new THREE.MeshStandardMaterial({
    color: 0xc7834f,
    roughness: 0.86,
    metalness: 0,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const opportunityMarkers = new Map<string, OpportunityMarkerRecord>();
  let opportunityMarkerGeneration = 0;

  const createCrossingMarkerRecord = (
    opportunity: VillageOpportunityView
  ): OpportunityMarkerRecord => {
    const root = new THREE.Group();
    root.name = `village-opportunity-${opportunity.siteId}`;
    root.userData.siteId = opportunity.siteId;
    root.userData.kind = opportunity.kind;
    const deck = new THREE.Mesh(opportunityDeckGeo, opportunityDeckMat);
    deck.name = "opportunity-deck";
    const postA = new THREE.Mesh(opportunityPostGeo, opportunityPostMat);
    postA.name = "opportunity-post";
    const postB = new THREE.Mesh(opportunityPostGeo, opportunityPostMat);
    postB.name = "opportunity-post";
    for (const mesh of [deck, postA, postB]) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      root.add(mesh);
    }
    opportunityRoot.add(root);
    return {
      root,
      markerType: "crossing",
      deck,
      postA,
      postB,
      stakes: [],
      supportStones: [],
      claimStone: null,
      cloth: null,
      progressStones: [],
      seenGeneration: opportunityMarkerGeneration,
    };
  };

  const createProjectMarkerRecord = (
    opportunity: VillageOpportunityView
  ): OpportunityMarkerRecord => {
    const root = new THREE.Group();
    root.name = `village-opportunity-${opportunity.siteId}`;
    root.userData.siteId = opportunity.siteId;
    root.userData.kind = opportunity.kind;
    const stakes: THREE.Mesh[] = [];
    for (let index = 0; index < 2; index += 1) {
      const stake = new THREE.Mesh(projectStakeGeo, projectStakeMat);
      stake.name = "project-proposal-stake";
      stake.castShadow = false;
      stake.receiveShadow = false;
      root.add(stake);
      stakes.push(stake);
    }
    const supportStones: THREE.Mesh[] = [];
    for (let index = 0; index < 3; index += 1) {
      const stone = new THREE.Mesh(projectSupportGeo, projectSupportMat);
      stone.name = "project-support-stone";
      stone.castShadow = false;
      stone.receiveShadow = false;
      stone.visible = false;
      root.add(stone);
      supportStones.push(stone);
    }
    const claimStone = new THREE.Mesh(projectStoneGeo, projectClaimMat);
    claimStone.name = "project-claim-stone";
    claimStone.castShadow = false;
    claimStone.receiveShadow = false;
    claimStone.visible = false;
    root.add(claimStone);
    const cloth = new THREE.Mesh(projectClothGeo, projectClothMat);
    cloth.name = "project-proposal-cloth";
    cloth.castShadow = false;
    cloth.receiveShadow = false;
    cloth.visible = false;
    root.add(cloth);
    const progressStones: THREE.Mesh[] = [];
    for (let index = 0; index < 3; index += 1) {
      const material = new THREE.Mesh(projectProgressGeo, projectProgressMat);
      material.name = "project-material-stone";
      material.castShadow = false;
      material.receiveShadow = false;
      material.visible = false;
      root.add(material);
      progressStones.push(material);
    }
    opportunityRoot.add(root);
    return {
      root,
      markerType: "project",
      deck: null,
      postA: null,
      postB: null,
      stakes: stakes,
      supportStones,
      claimStone,
      cloth,
      progressStones,
      seenGeneration: opportunityMarkerGeneration,
    };
  };

  let plan: VillagePlan = resolveVillageScenePlan(
    runtime.getWorldState(),
    runtime.getEnvironment()
  );
  let heightSampler = createTerrainHeightSampler(runtime.getWorldState());
  let simSpeed: VillageSimSpeed = 1;
  let tool: VillageTool = DEFAULT_VILLAGE_TOOL;
  let hudHidden = options.hudHidden === true;
  let hoverLabel: string | null = null;
  let hoverCacheKey: string | null = null;
  let disposed = false;
  const rigs = new Map<string, ResidentRigRecord>();
  const visualTarget: VillageVisualOffset = { x: 0, z: 0 };
  let latestObservation: VillageObservationView = runtime.getObservation();
  let lastSimObservationEpoch =
    runtime.getSimulationObservationEpoch?.() ?? 0;
  let workerExtrapolationSeconds = 0;
  let lastWorldVersion = runtime.getWorldState().version;
  let cachedMacroTerrainVersion = -1;
  let cachedBuildableMask = new Uint8Array(24 * 24);
  let cachedHeightMap = new Float32Array(24 * 24);
  let shadowUpdateTimer = 0;
  const cachedMacroSites: { id: string; kind: string; x: number; z: number }[] = [];
  const cachedMacroResidents: { x: number; z: number }[] = [];
  let lastEnvironmentRevision = -1;
  let lastEnvironmentFingerprint = "";
  let lastMarkerObservation: VillageObservationView | null = null;
  const seasonOverride = options.seasonOverride ?? null;
  let timeOfDay: VillageTimeOfDay = "day";
  let autoAdvanceSeasons = true;
  const villageMood = createVillageMoodSample();
  let presentationDusk = 0;

  const simulationDisplaySeconds = (): number =>
    runtime.getSimulationDisplaySeconds?.() ?? latestObservation.timeSeconds;

  const resolvePresentation = () => {
    const core = latestObservation.core;
    const factors =
      core &&
      typeof core === "object" &&
      core !== null &&
      "environmentFactors" in core
        ? (core as { environmentFactors?: import("@blocks/core").VillageEnvironmentFactors })
            .environmentFactors
        : undefined;
    return deriveVillagePresentation({
      elapsedSeconds: simulationDisplaySeconds(),
      environmentFactors: factors,
      seasonOverride,
      timeOfDayOverride: timeOfDay,
      autoAdvanceSeasons,
    });
  };

  const syncOpportunityMarkers = (
    observation: VillageObservationView
  ): void => {
    if (observation === lastMarkerObservation) return;
    lastMarkerObservation = observation;
    opportunityMarkerGeneration += 1;
    for (const opportunity of observation.opportunities) {
      const marker = describeVillageProjectMarker(opportunity);
      if (!marker) continue;
      let record = opportunityMarkers.get(opportunity.siteId);
      const wantedType = marker.crossing ? "crossing" : "project";
      if (record && record.markerType !== wantedType) {
        disposeMarkerRecordGeometry(record);
        opportunityMarkers.delete(opportunity.siteId);
        record = undefined;
      }
      if (!record) {
        record = marker.crossing
          ? createCrossingMarkerRecord(opportunity)
          : createProjectMarkerRecord(opportunity);
        opportunityMarkers.set(opportunity.siteId, record);
      }
      record.seenGeneration = opportunityMarkerGeneration;
      const [wx, , wz] = gridToWorld(
        marker.cell.x,
        marker.cell.z,
        GRID_SIZE,
        0
      );
      if (marker.crossing) {
        record.root.position.set(wx, BRIDGE_DECK_Y, wz);
        record.root.rotation.y = marker.yaw;
        record.root.visible = true;
        const progress = Math.max(0.08, Math.min(1, marker.progress));
        record.deck?.scale.set(1, 1, marker.span * (0.18 + 0.82 * progress));
        const postOffset = TILE_SIZE * 0.46 * Math.min(1, marker.span);
        record.postA?.position.set(0, TILE_SIZE * 0.18, postOffset);
        record.postB?.position.set(0, TILE_SIZE * 0.18, -postOffset);
        record.root.userData.stage = marker.stage;
        record.root.userData.progress = progress;
        record.root.userData.selected = true;
        record.root.userData.markerKind = marker.markerKind;
        record.root.userData.supporterCount = marker.supporterCount;
        if (marker.proposerId) record.root.userData.proposerId = marker.proposerId;
        continue;
      }

      const terrainElevation =
        runtime.getWorldState().terrain[marker.cell.z]?.[marker.cell.x]
          ?.elevation ?? 0;
      const [gx, gy, gz] = gridToWorld(
        marker.cell.x,
        marker.cell.z,
        GRID_SIZE,
        terrainElevation
      );
      const surfaceY = heightSampler(marker.cell.x, marker.cell.z);
      record.root.position.set(
        wx,
        Math.max(surfaceY, gy) + PROJECT_MARKER_SURFACE_OFFSET,
        wz
      );
      record.root.rotation.y = marker.rotationY;
      record.root.visible = true;
      record.root.userData.stage = marker.stage;
      record.root.userData.progress = marker.progress;
      record.root.userData.selected = marker.stage === "claimed" || marker.stage === "building";
      record.root.userData.markerKind = marker.markerKind;
      record.root.userData.supporterCount = marker.supporterCount;
      if (marker.proposerId) record.root.userData.proposerId = marker.proposerId;

      // Two subdued timber stakes mark the actual proposal site; a tied
      // cloth ribbon marks the proposal until construction takes over.
      const [stakeA, stakeB] = record.stakes;
      if (stakeA) stakeA.position.set(-TILE_SIZE * 0.22, TILE_SIZE * 0.12, -TILE_SIZE * 0.14);
      if (stakeB) stakeB.position.set(TILE_SIZE * 0.2, TILE_SIZE * 0.12, TILE_SIZE * 0.16);
      if (record.cloth) {
        record.cloth.visible = marker.stage !== "building";
        record.cloth.position.set(
          -TILE_SIZE * 0.17,
          TILE_SIZE * 0.2,
          -TILE_SIZE * 0.14
        );
        record.cloth.rotation.z = 0.24;
      }

      // Support stones count actual supporterIds only (never attendance).
      for (let index = 0; index < record.supportStones.length; index += 1) {
        const stone = record.supportStones[index]!;
        const visible = index < Math.min(3, marker.supporterCount);
        stone.visible = visible;
        if (!visible) continue;
        const [px, pz] = PROJECT_SUPPORT_STONE_OFFSETS[index]!;
        stone.position.set(px * TILE_SIZE, 0.035, pz * TILE_SIZE);
        stone.rotation.y = ((index + 1) * 0.7) % Math.PI;
      }

      // Claimed proposals add a pale central claim stone.
      if (record.claimStone) {
        const claimed = marker.stage === "claimed" || marker.stage === "building";
        record.claimStone.visible = claimed;
        record.claimStone.position.set(0, 0.07, 0);
      }

      // Material/build progress adds a growing stone/timber stockpile.
      const building = marker.stage === "building";
      const visibleProgress = building
        ? Math.max(1, Math.min(3, Math.ceil(marker.progress * 3)))
        : 0;
      for (let index = 0; index < record.progressStones.length; index += 1) {
        const material = record.progressStones[index]!;
        const visible = index < visibleProgress;
        material.visible = visible;
        if (!visible) continue;
        const t = Math.max(0.1, marker.progress);
        material.position.set(
          TILE_SIZE * (index - (visibleProgress - 1) / 2) * 0.18,
          TILE_SIZE * 0.055 * (1 + index * 0.18),
          0
        );
        material.scale.set(1, 1 + t * 0.45, 1 + t * 0.4);
        material.rotation.y = (index - 1) * 0.14;
      }
    }
    for (const [siteId, record] of opportunityMarkers) {
      if (record.seenGeneration === opportunityMarkerGeneration) continue;
      disposeMarkerRecordGeometry(record);
      opportunityMarkers.delete(siteId);
    }
  };

  // --- Physical realized walls (authoritative environment placements) ------
  const wallRoot = new THREE.Group();
  wallRoot.name = "village-walls";
  scene.add(wallRoot);
  let wallKit: VillageMaterialKit | null = null;
  let wallSignature = "";
  const ensureVillageKit = (): VillageMaterialKit => {
    if (!wallKit) wallKit = createVillageMaterialKit();
    return wallKit;
  };
  const disposeWallGeometry = (): void => {
    wallRoot.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) mesh.geometry.dispose();
    });
    wallRoot.clear();
  };
  const syncWallLayer = (): void => {
    const environment = runtime.getEnvironment();
    const segments = collectVillageWallSegments(environment);
    const worldState = runtime.getWorldState();
    const signature = `${worldState.version}:${segments
      .map(
        (segment) =>
          `${segment.id}@${segment.cell.x},${segment.cell.z}:${segment.rotationY}:${segment.length}`
      )
      .join("|")}`;
    if (signature === wallSignature) return;
    wallSignature = signature;
    disposeWallGeometry();
    if (segments.length === 0) return;
    const kit = ensureVillageKit();
    for (const segment of segments) {
      const terrainElevation =
        worldState.terrain[segment.cell.z]?.[segment.cell.x]?.elevation ?? 0;
      const [wx, gy, wz] = gridToWorld(
        segment.cell.x,
        segment.cell.z,
        GRID_SIZE,
        terrainElevation
      );
      const surfaceY = heightSampler(segment.cell.x, segment.cell.z);
      const group = new THREE.Group();
      group.name = `village-wall-${segment.id}`;
      group.userData.placementId = segment.placementId;
      group.userData.kind = "wall";
      group.position.set(wx, Math.max(surfaceY, gy), wz);
      group.rotation.y = segment.rotationY;
      wallRoot.add(group);
      addDryStoneWall(group, kit, {
        length: TILE_SIZE * 0.86 * segment.length,
        depth: TILE_SIZE * 0.2,
        courses: 4,
        courseHeight: 0.075,
        capHeight: 0.045,
        seed: hashId(segment.id) || 1,
      });
    }
  };

  // Settlement sketch overlay is retired for M1: civic trade structures and
  // lodge/inn cottage upgrades now resolve as `ResolvedBuilding` entries
  // and render through `meshLayer` + `composeBuilding`. Keep the named root as
  // the stable scene-graph anchor while the shared mesh layer owns placement.
  const settlementRoot = new THREE.Group();
  settlementRoot.name = "village-settlement";
  scene.add(settlementRoot);
  const disposeSettlementGeometry = (): void => {
    settlementRoot.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) mesh.geometry.dispose();
    });
    settlementRoot.clear();
  };
  const syncSettlementLayer = (): void => {
    if (settlementRoot.children.length === 0) return;
    disposeSettlementGeometry();
  };

  // --- Emergent starter smart objects (Hearth + Berry Grove) ---------------
  // Presentation only: each record is drawn from the authoritative work-site
  // observation emitted by core; no simulation outcome is inferred here.
  const smartObjectRoot = new THREE.Group();
  smartObjectRoot.name = "village-smart-objects";
  scene.add(smartObjectRoot);
  const hearthStoneGeo = createSketchBox(
    TILE_SIZE * 0.14,
    0.075,
    TILE_SIZE * 0.12,
    {
      seed: 53,
      amplitude: 0.008,
      frequency: 4,
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
      batter: 0.1,
      lockBottom: true,
    }
  );
  const hearthLogGeo = createSketchBox(
    TILE_SIZE * 0.25,
    0.06,
    TILE_SIZE * 0.07,
    {
      seed: 59,
      amplitude: 0.006,
      frequency: 4,
      widthSegments: 3,
      heightSegments: 1,
      depthSegments: 1,
      lockBottom: true,
    }
  );
  const hearthFlameGeo = createSketchCylinder(0.02, 0.075, 0.2, 7, 3, {
    seed: 61,
    amplitude: 0.006,
    frequency: 4,
  });
  hearthFlameGeo.translate(0, 0.1, 0);
  const hearthEmberGeo = createSketchBox(0.1, 0.045, 0.095, {
    seed: 67,
    amplitude: 0.005,
    frequency: 4,
    widthSegments: 2,
    heightSegments: 2,
    depthSegments: 2,
    lockBottom: true,
  });
  const grovePatchGeo = createSketchCylinder(
    TILE_SIZE * 0.3,
    TILE_SIZE * 0.34,
    0.035,
    10,
    1,
    { seed: 71, amplitude: 0.006, frequency: 3 }
  );
  const groveShrubGeo = createSketchCylinder(
    0.075,
    0.12,
    0.17,
    6,
    2,
    { seed: 73, amplitude: 0.01, frequency: 4 }
  );
  const groveBerryGeo = new THREE.IcosahedronGeometry(0.024, 0);
  const hearthFlameMat = new THREE.MeshStandardMaterial({
    color: "#e8843c",
    emissive: "#ff7a2a",
    emissiveIntensity: 1.15,
    roughness: 0.65,
    metalness: 0,
  });
  const hearthEmberMat = new THREE.MeshStandardMaterial({
    color: "#7a3520",
    emissive: "#ff5a1f",
    emissiveIntensity: 0.95,
    roughness: 0.85,
    metalness: 0,
  });
  const grovePatchMat = new THREE.MeshStandardMaterial({
    color: "#5d6a42",
    roughness: 0.95,
    metalness: 0,
  });
  const groveBerryMat = new THREE.MeshStandardMaterial({
    color: "#9f3b4a",
    roughness: 0.8,
    metalness: 0,
  });
  const HEARTH_RING_STONES = 8;
  interface SmartObjectRecord {
    root: THREE.Group;
    siteId: string;
    kind: "hearth" | "berry_grove";
    flame: THREE.Mesh | null;
    phase: number;
    seenGeneration: number;
  }
  const smartObjectRecords = new Map<string, SmartObjectRecord>();
  const activeSmartObjectFlames: Array<{
    flame: THREE.Mesh;
    phase: number;
  }> = [];
  let smartObjectGeneration = 0;
  let lastSmartObjectObservation: VillageObservationView | null = null;

  const createHearthRecord = (site: {
    readonly id: string;
    readonly cell: VillageCell;
  }): SmartObjectRecord => {
    const kit = ensureVillageKit();
    const root = new THREE.Group();
    root.name = `village-hearth-${site.id}`;
    root.userData.siteId = site.id;
    root.userData.kind = "hearth";
    const seed = hashId(site.id) || 1;
    for (let index = 0; index < HEARTH_RING_STONES; index += 1) {
      const angle = (index / HEARTH_RING_STONES) * Math.PI * 2;
      const stone = new THREE.Mesh(hearthStoneGeo, kit.stone);
      stone.name = "hearth-ring-stone";
      stone.position.set(
        Math.cos(angle) * TILE_SIZE * 0.22,
        0.038,
        Math.sin(angle) * TILE_SIZE * 0.22
      );
      stone.rotation.y = -angle;
      stone.castShadow = false;
      stone.receiveShadow = false;
      root.add(stone);
    }
    const logA = new THREE.Mesh(hearthLogGeo, kit.darkTimber);
    logA.name = "hearth-log";
    logA.position.set(0, 0.07, 0);
    logA.rotation.y = 0.55 + (seed % 7) * 0.04;
    logA.castShadow = false;
    logA.receiveShadow = false;
    root.add(logA);
    const logB = new THREE.Mesh(hearthLogGeo, kit.oak);
    logB.name = "hearth-log";
    logB.position.set(0, 0.075, 0);
    logB.rotation.y = -0.7;
    logB.castShadow = false;
    logB.receiveShadow = false;
    root.add(logB);
    const ember = new THREE.Mesh(hearthEmberGeo, hearthEmberMat);
    ember.name = "hearth-ember";
    ember.position.set(0, 0.09, 0);
    ember.rotation.y = (seed % 13) * 0.11;
    ember.castShadow = false;
    ember.receiveShadow = false;
    root.add(ember);
    const flame = new THREE.Mesh(hearthFlameGeo, hearthFlameMat);
    flame.name = "hearth-flame";
    flame.userData.dynamic = true;
    flame.position.set(0, 0.105, 0);
    flame.castShadow = false;
    flame.receiveShadow = false;
    root.add(flame);
    smartObjectRoot.add(root);
    const phase = ((seed % 628) / 100) as number;
    activeSmartObjectFlames.push({ flame, phase });
    return {
      root,
      siteId: site.id,
      kind: "hearth",
      flame,
      phase,
      seenGeneration: smartObjectGeneration,
    };
  };

  const createBerryGroveRecord = (site: {
    readonly id: string;
    readonly cell: VillageCell;
  }): SmartObjectRecord => {
    const kit = ensureVillageKit();
    const root = new THREE.Group();
    root.name = `village-berry-grove-${site.id}`;
    root.userData.siteId = site.id;
    root.userData.kind = "berry_grove";
    const seed = hashId(site.id) || 1;
    const patch = new THREE.Mesh(grovePatchGeo, grovePatchMat);
    patch.name = "berry-grove-patch";
    patch.position.set(0, 0.018, 0);
    patch.castShadow = false;
    patch.receiveShadow = false;
    root.add(patch);
    for (let index = 0; index < 4; index += 1) {
      const angle = (index / 4) * Math.PI * 2 + (seed % 17) * 0.03;
      const radius = TILE_SIZE * (0.1 + ((seed >>> (index * 3)) % 9) * 0.012);
      const shrub = new THREE.Mesh(
        groveShrubGeo,
        index % 2 === 0 ? kit.sage : kit.grass
      );
      shrub.name = "berry-grove-shrub";
      shrub.position.set(
        Math.cos(angle) * radius,
        0.105 + ((seed >>> (index * 4)) % 5) * 0.004,
        Math.sin(angle) * radius
      );
      shrub.rotation.y = angle;
      shrub.castShadow = false;
      shrub.receiveShadow = false;
      root.add(shrub);
      for (let berry = 0; berry < 2; berry += 1) {
        const berryAngle = angle + (berry === 0 ? 0.4 : -0.35);
        const dot = new THREE.Mesh(groveBerryGeo, groveBerryMat);
        dot.name = "berry-grove-berry";
        dot.position.set(
          Math.cos(berryAngle) * radius * 0.92,
          0.17 + berry * 0.025,
          Math.sin(berryAngle) * radius * 0.92
        );
        dot.castShadow = false;
        dot.receiveShadow = false;
        root.add(dot);
      }
    }
    smartObjectRoot.add(root);
    return {
      root,
      siteId: site.id,
      kind: "berry_grove",
      flame: null,
      phase: 0,
      seenGeneration: smartObjectGeneration,
    };
  };

  const syncSmartObjects = (
    observation: VillageObservationView
  ): void => {
    if (observation === lastSmartObjectObservation) return;
    lastSmartObjectObservation = observation;
    smartObjectGeneration += 1;
    const worldState = runtime.getWorldState();
    for (const site of observation.workSites) {
      if (site.kind !== "hearth" && site.kind !== "berry_grove") continue;
      let record = smartObjectRecords.get(site.id);
      if (!record) {
        record =
          site.kind === "hearth"
            ? createHearthRecord(site)
            : createBerryGroveRecord(site);
        smartObjectRecords.set(site.id, record);
      }
      record.seenGeneration = smartObjectGeneration;
      const terrainElevation =
        worldState.terrain[site.cell.z]?.[site.cell.x]?.elevation ?? 0;
      const [wx, gy, wz] = gridToWorld(
        site.cell.x,
        site.cell.z,
        GRID_SIZE,
        terrainElevation
      );
      const surfaceY = heightSampler(site.cell.x, site.cell.z);
      record.root.position.set(
        wx,
        Math.max(surfaceY, gy) + 0.012,
        wz
      );
      record.root.visible = true;
      record.root.userData.active = site.active;
    }
    for (const [siteId, record] of smartObjectRecords) {
      if (record.seenGeneration === smartObjectGeneration) continue;
      if (record.flame) {
        const index = activeSmartObjectFlames.findIndex(
          (entry) => entry.flame === record.flame
        );
        if (index >= 0) activeSmartObjectFlames.splice(index, 1);
      }
      record.root.removeFromParent();
      smartObjectRecords.delete(siteId);
    }
    smartObjectRoot.userData.smartObjectCount = smartObjectRecords.size;
  };

  // --- Landscape history: desire trails, fallow beds, irrigation ---------
  const landHistoryRoot = new THREE.Group();
  landHistoryRoot.name = "village-land-history";
  scene.add(landHistoryRoot);
  const macroEvents = createMacroEventsController();
  scene.add(macroEvents.group);
  const getMacroSummary = () => macroEvents.getSummary().macro;
  if (typeof window !== "undefined") {
    (window as typeof window & { __villageMacroSummary?: typeof getMacroSummary }).__villageMacroSummary =
      getMacroSummary;
  }
  const irrigationRoot = new THREE.Group();
  irrigationRoot.name = "village-irrigation";
  scene.add(irrigationRoot);
  const fallowRoot = new THREE.Group();
  fallowRoot.name = "village-fallow-beds";
  scene.add(fallowRoot);

  // Desire trails: fixed-capacity ribbon mesh updated only on discrete state
  // changes (never per frame), with vertex-color tiers + fade approximation.
  const trailPositions = new Float32Array(
    MAX_TRAIL_SEGMENTS * TRAIL_VERTS_PER_SEGMENT * 3
  );
  const trailColors = new Float32Array(
    MAX_TRAIL_SEGMENTS * TRAIL_VERTS_PER_SEGMENT * 4
  );
  const trailIndices = new Uint16Array(
    MAX_TRAIL_SEGMENTS * TRAIL_INDICES_PER_SEGMENT
  );
  for (let index = 0; index < MAX_TRAIL_SEGMENTS; index += 1) {
    const baseV = index * TRAIL_VERTS_PER_SEGMENT;
    const baseI = index * TRAIL_INDICES_PER_SEGMENT;
    trailIndices[baseI] = baseV;
    trailIndices[baseI + 1] = baseV + 1;
    trailIndices[baseI + 2] = baseV + 2;
    trailIndices[baseI + 3] = baseV + 1;
    trailIndices[baseI + 4] = baseV + 3;
    trailIndices[baseI + 5] = baseV + 2;
    trailIndices[baseI + 6] = baseV + 2;
    trailIndices[baseI + 7] = baseV + 3;
    trailIndices[baseI + 8] = baseV + 4;
    trailIndices[baseI + 9] = baseV + 3;
    trailIndices[baseI + 10] = baseV + 5;
    trailIndices[baseI + 11] = baseV + 4;
  }
  const trailGeometry = new THREE.BufferGeometry();
  const trailPositionAttr = new THREE.BufferAttribute(trailPositions, 3);
  const trailColorAttr = new THREE.BufferAttribute(trailColors, 4);
  trailPositionAttr.setUsage(THREE.DynamicDrawUsage);
  trailColorAttr.setUsage(THREE.DynamicDrawUsage);
  trailGeometry.setAttribute("position", trailPositionAttr);
  trailGeometry.setAttribute("color", trailColorAttr);
  trailGeometry.setIndex(new THREE.BufferAttribute(trailIndices, 1));
  trailGeometry.setDrawRange(0, 0);
  const trailMaterial = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const trailMesh = new THREE.Mesh(trailGeometry, trailMaterial);
  trailMesh.name = "village-desire-trails";
  trailMesh.frustumCulled = false;
  trailMesh.castShadow = false;
  trailMesh.receiveShadow = false;
  trailMesh.renderOrder = 1;
  trailMesh.visible = false;
  landHistoryRoot.add(trailMesh);
  const trailTints: Record<VillageTrailView["tier"], THREE.Color> = {
    trampled: new THREE.Color("#7f775d"),
    footpath: new THREE.Color("#9e8f6d"),
    lane: new THREE.Color("#b8aa8a"),
  };

  // Channel earth (dry beds / excavated works) and wet blue ribbon: fixed
  // pooled cells, static index topology, updated only on state changes.
  const makeStaticStripGeometry = (): {
    geometry: THREE.BufferGeometry;
    positions: Float32Array;
    colors: Float32Array;
    positionAttr: THREE.BufferAttribute;
    colorAttr: THREE.BufferAttribute;
  } => {
    const positions = new Float32Array(
      MAX_CHANNEL_CELLS * CHANNEL_VERTS_PER_CELL * 3
    );
    const colors = new Float32Array(
      MAX_CHANNEL_CELLS * CHANNEL_VERTS_PER_CELL * 4
    );
    const indices = new Uint16Array(
      MAX_CHANNEL_CELLS * CHANNEL_INDICES_PER_CELL
    );
    for (let index = 0; index < MAX_CHANNEL_CELLS; index += 1) {
      const baseV = index * CHANNEL_VERTS_PER_CELL;
      const baseI = index * CHANNEL_INDICES_PER_CELL;
      indices[baseI] = baseV;
      indices[baseI + 1] = baseV + 1;
      indices[baseI + 2] = baseV + 3;
      indices[baseI + 3] = baseV + 1;
      indices[baseI + 4] = baseV + 4;
      indices[baseI + 5] = baseV + 3;
      indices[baseI + 6] = baseV + 1;
      indices[baseI + 7] = baseV + 2;
      indices[baseI + 8] = baseV + 4;
      indices[baseI + 9] = baseV + 2;
      indices[baseI + 10] = baseV + 5;
      indices[baseI + 11] = baseV + 4;
    }
    const geometry = new THREE.BufferGeometry();
    const positionAttr = new THREE.BufferAttribute(positions, 3);
    const colorAttr = new THREE.BufferAttribute(colors, 4);
    positionAttr.setUsage(THREE.DynamicDrawUsage);
    colorAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position", positionAttr);
    geometry.setAttribute("color", colorAttr);
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    return { geometry, positions, colors, positionAttr, colorAttr };
  };
  const earthStrip = makeStaticStripGeometry();
  const earthMaterial = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const earthMesh = new THREE.Mesh(earthStrip.geometry, earthMaterial);
  earthMesh.name = "village-channel-earth";
  earthMesh.frustumCulled = false;
  earthMesh.castShadow = false;
  earthMesh.receiveShadow = false;
  earthMesh.renderOrder = 1;
  earthMesh.visible = false;
  irrigationRoot.add(earthMesh);

  const waterStrip = makeStaticStripGeometry();
  const waterMaterial = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const waterMesh = new THREE.Mesh(waterStrip.geometry, waterMaterial);
  waterMesh.name = "village-channel-water";
  waterMesh.frustumCulled = false;
  waterMesh.castShadow = false;
  waterMesh.receiveShadow = false;
  waterMesh.renderOrder = 2;
  waterMesh.visible = false;
  irrigationRoot.add(waterMesh);
  const earthCenterColor = new THREE.Color("#6f573b");
  const earthEdgeColor = new THREE.Color("#9d7d56");
  const waterCenterColor = new THREE.Color("#5b9dbd");
  const waterEdgeColor = new THREE.Color("#84bccf");

  const writeChannelStrip = (
    groups: readonly (readonly VillageCell[])[],
    kind: "earth" | "water"
  ): number => {
    const strip = kind === "earth" ? earthStrip : waterStrip;
    const positions = strip.positions;
    const colors = strip.colors;
    const centerColor = kind === "earth" ? earthCenterColor : waterCenterColor;
    const edgeColor = kind === "earth" ? earthEdgeColor : waterEdgeColor;
    const centerAlpha = kind === "earth" ? 0.9 : 0.84;
    const edgeAlpha = kind === "earth" ? 0.54 : 0.4;
    const halfWidth = TILE_SIZE * (kind === "earth" ? 0.31 : 0.155);
    const lift = kind === "earth" ? CHANNEL_EARTH_LIFT : CHANNEL_WATER_LIFT;
    const offset = ((GRID_SIZE - 1) * TILE_SIZE) / 2;
    let count = 0;
    for (const group of groups) {
      for (let index = 0; index < group.length; index += 1) {
        if (count >= MAX_CHANNEL_CELLS) return count;
        const cell = group[index]!;
        let dirX = 0;
        let dirZ = 0;
        for (let otherIndex = 0; otherIndex < group.length; otherIndex += 1) {
          if (otherIndex === index) continue;
          const other = group[otherIndex]!;
          const ox = other.x - cell.x;
          const oz = other.z - cell.z;
          if (Math.abs(ox) + Math.abs(oz) !== 1) continue;
          const length = Math.hypot(ox, oz);
          dirX += ox / length;
          dirZ += oz / length;
        }
        let dirLength = Math.hypot(dirX, dirZ);
        if (dirLength < 1e-5) {
          if (((cell.x + cell.z) & 1) === 0) {
            dirX = 1;
            dirZ = 0;
          } else {
            dirX = 0;
            dirZ = 1;
          }
          dirLength = 1;
        }
        dirX /= dirLength;
        dirZ /= dirLength;
        const perpX = -dirZ;
        const perpZ = dirX;
        const halfLength = TILE_SIZE * 0.62;
        const centerX = cell.x * TILE_SIZE - offset;
        const centerZ = cell.z * TILE_SIZE - offset;
        const baseV = count * CHANNEL_VERTS_PER_CELL;
        for (let row = 0; row < 2; row += 1) {
          const along = row === 0 ? -halfLength : halfLength;
          for (let col = 0; col < 3; col += 1) {
            const across = (col - 1) * halfWidth;
            const wx = centerX + dirX * along + perpX * across;
            const wz = centerZ + dirZ * along + perpZ * across;
            const gx = (wx + offset) / TILE_SIZE;
            const gz = (wz + offset) / TILE_SIZE;
            const wy = heightSampler(gx, gz) + lift;
            const vertexIndex = baseV + row * 3 + col;
            positions[vertexIndex * 3] = wx;
            positions[vertexIndex * 3 + 1] = wy;
            positions[vertexIndex * 3 + 2] = wz;
            const color = col === 1 ? centerColor : edgeColor;
            colors[vertexIndex * 4] = color.r;
            colors[vertexIndex * 4 + 1] = color.g;
            colors[vertexIndex * 4 + 2] = color.b;
            colors[vertexIndex * 4 + 3] = col === 1 ? centerAlpha : edgeAlpha;
          }
        }
        count += 1;
      }
    }
    return count;
  };

  const writeTrails = (trails: readonly VillageTrailView[]): void => {
    const offset = ((GRID_SIZE - 1) * TILE_SIZE) / 2;
    let count = 0;
    for (const trail of trails) {
      if (count >= MAX_TRAIL_SEGMENTS) break;
      const fade = Math.max(0, Math.min(1, trail.fade));
      const alpha = fade * 0.62;
      if (alpha <= 0.004) continue;
      const fromX = trail.from.x * TILE_SIZE - offset;
      const fromZ = trail.from.z * TILE_SIZE - offset;
      const toX = trail.to.x * TILE_SIZE - offset;
      const toZ = trail.to.z * TILE_SIZE - offset;
      const dx = toX - fromX;
      const dz = toZ - fromZ;
      const length = Math.hypot(dx, dz);
      if (length < 1e-5) continue;
      const dirX = dx / length;
      const dirZ = dz / length;
      const perpX = -dirZ;
      const perpZ = dirX;
      const halfWidth =
        TILE_SIZE * 0.095 * Math.max(0.4, Math.min(1, trail.width));
      const curve =
        ((((hashId(trail.edgeId) >>> 0) % 1000) / 1000) - 0.5) * 0.08;
      const tint = trailTints[trail.tier] ?? trailTints.trampled;
      const baseV = count * TRAIL_VERTS_PER_SEGMENT;
      for (let row = 0; row < 3; row += 1) {
        const t = row / 2;
        const bow = Math.sin(t * Math.PI) * curve;
        const centerX = fromX + dx * t + perpX * bow;
        const centerZ = fromZ + dz * t + perpZ * bow;
        const taper = row === 1 ? 1 : 0.78;
        for (let col = 0; col < 2; col += 1) {
          const side = col === 0 ? -1 : 1;
          const wx = centerX + perpX * halfWidth * side * taper;
          const wz = centerZ + perpZ * halfWidth * side * taper;
          const gx = (wx + offset) / TILE_SIZE;
          const gz = (wz + offset) / TILE_SIZE;
          const wy = heightSampler(gx, gz) + TRAIL_SURFACE_LIFT;
          const vertexIndex = baseV + row * 2 + col;
          trailPositions[vertexIndex * 3] = wx;
          trailPositions[vertexIndex * 3 + 1] = wy;
          trailPositions[vertexIndex * 3 + 2] = wz;
          trailColors[vertexIndex * 4] = tint.r;
          trailColors[vertexIndex * 4 + 1] = tint.g;
          trailColors[vertexIndex * 4 + 2] = tint.b;
          trailColors[vertexIndex * 4 + 3] =
            alpha * 0.62 * (0.68 + 0.32 * Math.sin(t * Math.PI));
        }
      }
      count += 1;
    }
    trailGeometry.setDrawRange(0, count * TRAIL_INDICES_PER_SEGMENT);
    trailMesh.visible = count > 0;
    if (count > 0) {
      trailPositionAttr.needsUpdate = true;
      trailColorAttr.needsUpdate = true;
    }
    trailMesh.userData.trailCount = count;
  };

  const writeIrrigationLayers = (
    channels: readonly VillageChannelView[],
    works: readonly VillageChannelWorkView[]
  ): void => {
    const earthGroups: Array<readonly VillageCell[]> = [];
    for (const work of works) earthGroups.push(work.cells);
    for (const channel of channels) earthGroups.push(channel.cells);
    const earthCount = writeChannelStrip(earthGroups, "earth");
    earthStrip.geometry.setDrawRange(
      0,
      earthCount * CHANNEL_INDICES_PER_CELL
    );
    earthMesh.visible = earthCount > 0;
    if (earthCount > 0) {
      earthStrip.positionAttr.needsUpdate = true;
      earthStrip.colorAttr.needsUpdate = true;
    }
    earthMesh.userData.cellCount = earthCount;

    const wetGroups: Array<readonly VillageCell[]> = [];
    for (const channel of channels) {
      if (channel.wet && !channel.blocked) wetGroups.push(channel.cells);
    }
    const waterCount = writeChannelStrip(wetGroups, "water");
    waterStrip.geometry.setDrawRange(
      0,
      waterCount * CHANNEL_INDICES_PER_CELL
    );
    waterMesh.visible = waterCount > 0;
    if (waterCount > 0) {
      waterStrip.positionAttr.needsUpdate = true;
      waterStrip.colorAttr.needsUpdate = true;
    }
    waterMesh.userData.cellCount = waterCount;
    irrigationRoot.userData.channelCount = channels.length;
    irrigationRoot.userData.wetChannelCount = wetGroups.length;
    irrigationRoot.userData.activeWorkCount = works.length;
  };

  // Fallow beds read as weedy, less-tended soil patches instead of deletion.
  const fallowPatchGeo = new THREE.CircleGeometry(0.36, 8);
  fallowPatchGeo.rotateX(-Math.PI / 2);
  const fallowTuftGeo = new THREE.ConeGeometry(0.045, 0.17, 4);
  fallowTuftGeo.translate(0, 0.085, 0);
  const fallowPatchMat = new THREE.MeshStandardMaterial({
    color: 0x79694c,
    roughness: 0.96,
    metalness: 0,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const fallowTuftMat = new THREE.MeshStandardMaterial({
    color: 0x74804c,
    roughness: 0.96,
    metalness: 0,
  });
  const fallowPatchMesh = new THREE.InstancedMesh(
    fallowPatchGeo,
    fallowPatchMat,
    MAX_FALLOW_SITES
  );
  fallowPatchMesh.name = "village-fallow-patches";
  fallowPatchMesh.count = 0;
  fallowPatchMesh.frustumCulled = false;
  fallowPatchMesh.castShadow = false;
  fallowPatchMesh.receiveShadow = false;
  fallowPatchMesh.renderOrder = 1;
  fallowPatchMesh.visible = false;
  fallowRoot.add(fallowPatchMesh);
  const fallowTuftMesh = new THREE.InstancedMesh(
    fallowTuftGeo,
    fallowTuftMat,
    MAX_FALLOW_SITES * FALLOW_TUFTS_PER_SITE
  );
  fallowTuftMesh.name = "village-fallow-weeds";
  fallowTuftMesh.count = 0;
  fallowTuftMesh.frustumCulled = false;
  fallowTuftMesh.castShadow = false;
  fallowTuftMesh.receiveShadow = false;
  fallowRoot.add(fallowTuftMesh);
  const fallowDummy = new THREE.Object3D();
  const writeFallowLayer = (fallow: readonly VillageFallowView[]): void => {
    const offset = ((GRID_SIZE - 1) * TILE_SIZE) / 2;
    const siteCount = Math.min(MAX_FALLOW_SITES, fallow.length);
    let tuftCount = 0;
    for (let index = 0; index < siteCount; index += 1) {
      const marker = fallow[index]!;
      const cell = marker.cell;
      const seed = hashMixCell(hashId(marker.siteId) || 1, cell.x, cell.z);
      const cellX = cell.x * TILE_SIZE - offset;
      const cellZ = cell.z * TILE_SIZE - offset;
      const patchY = heightSampler(cell.x, cell.z) + FALLOW_PATCH_LIFT;
      fallowDummy.position.set(cellX, patchY, cellZ);
      fallowDummy.rotation.set(0, ((seed >>> 0) % 628) / 100, 0);
      const patchScale = 0.86 + (((seed >>> 8) % 28) / 100);
      fallowDummy.scale.set(patchScale, 1, patchScale * 0.92);
      fallowDummy.updateMatrix();
      fallowPatchMesh.setMatrixAt(index, fallowDummy.matrix);
      for (
        let tuft = 0;
        tuft < FALLOW_TUFTS_PER_SITE &&
        tuftCount < MAX_FALLOW_SITES * FALLOW_TUFTS_PER_SITE;
        tuft += 1
      ) {
        const localHash =
          (Math.imul(seed ^ (tuft * 2654435761), 2246822519) >>> 0) || 1;
        const angle =
          ((localHash % 628) / 100) * 0.5 +
          tuft * ((Math.PI * 2) / FALLOW_TUFTS_PER_SITE);
        const radius = 0.08 + ((localHash >>> 9) % 100) / 100 * 0.24;
        const wx = cellX + Math.cos(angle) * radius;
        const wz = cellZ + Math.sin(angle) * radius;
        const gx = (wx + offset) / TILE_SIZE;
        const gz = (wz + offset) / TILE_SIZE;
        const wy = heightSampler(gx, gz) + FALLOW_PATCH_LIFT;
        fallowDummy.position.set(wx, wy, wz);
        fallowDummy.rotation.set(
          (((localHash >>> 16) % 20) - 10) * 0.015,
          angle,
          (((localHash >>> 20) % 20) - 10) * 0.014
        );
        const heightScale = 0.72 + ((localHash >>> 4) % 70) / 100;
        const widthScale = 0.72 + ((localHash >>> 11) % 52) / 100;
        fallowDummy.scale.set(widthScale, heightScale, widthScale);
        fallowDummy.updateMatrix();
        fallowTuftMesh.setMatrixAt(tuftCount, fallowDummy.matrix);
        tuftCount += 1;
      }
    }
    fallowPatchMesh.count = siteCount;
    fallowPatchMesh.visible = siteCount > 0;
    if (siteCount > 0) fallowPatchMesh.instanceMatrix.needsUpdate = true;
    fallowTuftMesh.count = tuftCount;
    fallowTuftMesh.visible = tuftCount > 0;
    if (tuftCount > 0) fallowTuftMesh.instanceMatrix.needsUpdate = true;
    fallowRoot.userData.fallowCount = siteCount;
  };

  let landscapeSignature = 0xffffffff;
  let landscapeInitialized = false;
  const syncLandscapeLayers = (): void => {
    const observation = latestObservation;
    const state = runtime.getWorldState();
    const environment = runtime.getEnvironment();
    const history = observation.landHistory as
      | VillageLandHistoryView
      | undefined;
    let hash = 2166136261;
    hash = hashMix(hash, state.version);
    hash = hashMix(hash, environment.revision);
    if (history) {
      hash = hashMix(hash, history.trails.length);
      for (const trail of history.trails) {
        hash = hashMixString(hash, trail.edgeId);
        hash = hashMixCell(hash, trail.from.x, trail.from.z);
        hash = hashMixCell(hash, trail.to.x, trail.to.z);
        hash = hashMix(hash, Math.round(trail.wear * 10000));
        hash = hashMix(hash, trail.passages);
        hash = hashMix(hash, Math.round(trail.fade * 1000));
        hash = hashMix(hash, Math.round(trail.width * 1000));
      }
      hash = hashMix(hash, history.fallow.length);
      for (const marker of history.fallow) {
        hash = hashMixString(hash, marker.siteId);
        hash = hashMixCell(hash, marker.cell.x, marker.cell.z);
      }
    }
    const rawEnv = environment as unknown as Record<string, unknown>;
    hash = hashChannelRecords(rawEnv.placements, false, hash);
    hash = hashChannelRecords(rawEnv.structurePlacements, false, hash);
    hash = hashChannelRecords(rawEnv.channels, true, hash);
    hash = hashChannelRecords(state.placements, false, hash);
    const rawEnvChanges = rawEnv.placeChanges;
    if (Array.isArray(rawEnvChanges)) {
      hash = hashMix(hash, rawEnvChanges.length);
      for (const candidate of rawEnvChanges) {
        if (!candidate || typeof candidate !== "object") continue;
        const change = candidate as Record<string, unknown>;
        if (change.kind !== "channel" && change.purpose !== "channel") continue;
        hash = hashMixString(
          hash,
          typeof change.siteId === "string" ? change.siteId : ""
        );
        const cells = Array.isArray(change.cells) ? change.cells : [];
        hash = hashMix(hash, cells.length);
        for (const cell of cells) {
          if (!cell || typeof cell !== "object") continue;
          const point = cell as { x?: unknown; z?: unknown };
          hash = hashMixCell(hash, point.x, point.z);
        }
      }
    }
    const core = observation.core as
      | { readonly projects?: readonly unknown[] }
      | null
      | undefined;
    const rawProjects =
      core && Array.isArray(core.projects) ? core.projects : EMPTY_PROJECTS;
    hash = hashMix(hash, rawProjects.length);
    for (const candidate of rawProjects) {
      if (!candidate || typeof candidate !== "object") continue;
      const project = candidate as Record<string, unknown>;
      hash = hashMixString(
        hash,
        typeof project.siteId === "string" ? project.siteId : ""
      );
      hash = hashMix(
        hash,
        typeof project.workerId === "string" && project.workerId.length > 0
          ? 1
          : 0
      );
      hash = hashMix(
        hash,
        typeof project.progressSeconds === "number" &&
          project.progressSeconds > 0
          ? 1
          : 0
      );
      hash = hashMix(
        hash,
        typeof project.completed === "number" && project.completed > 0 ? 1 : 0
      );
      hash = hashMix(
        hash,
        typeof project.phase === "string" ? hashId(project.phase) : 0
      );
      hash = hashMix(hash, project.selected === true ? 1 : 0);
    }
    for (const opportunity of observation.opportunities) {
      if (
        opportunity.kind !== "channel" &&
        opportunity.purpose !== "channel" &&
        opportunity.purpose !== "project:channel" &&
        opportunity.markerKind !== "channel"
      ) {
        continue;
      }
      hash = hashMixString(hash, opportunity.siteId);
      hash = hashMix(hash, opportunity.active ? 1 : 0);
      hash = hashMix(hash, opportunity.progress > 0 ? 1 : 0);
      hash = hashMix(hash, opportunity.completed ? 1 : 0);
      hash = hashMix(
        hash,
        typeof opportunity.phase === "string"
          ? hashId(opportunity.phase)
          : 0
      );
    }
    if (landscapeInitialized && hash === landscapeSignature) return;
    landscapeInitialized = true;
    landscapeSignature = hash;
    const channels = collectVillageChannelPlacements(environment, state);
    const works = collectVillageChannelWorks(
      environment,
      observation.opportunities,
      rawProjects
    );
    const trails = history
      ? filterVillageTrails(history.trails, { environment, state })
      : [];
    writeTrails(trails);
    writeIrrigationLayers(channels, works);
    writeFallowLayer(history ? history.fallow : []);
  };

  // --- Camera orbit/pan/zoom state -----------------------------------------
  const fitDistance =
    ((GRID_SIZE * TILE_SIZE * 0.5) / Math.tan((camera.fov * Math.PI) / 360)) *
    1.18;
  const minDistance = fitDistance * 0.1;
  const maxDistance = fitDistance * 2.2;
  const panLimit = GRID_SIZE * TILE_SIZE * 0.45;

  let yaw = 0.62;
  let pitch = 0.65;
  let distance = fitDistance * 0.52;
  let targetYaw = yaw;
  let targetPitch = pitch;
  let targetDistance = distance;
  const panTarget = new THREE.Vector3(0, 0, 0);
  const panGoal = new THREE.Vector3(0, 0, 0);
  let viewportWidth = 1280;
  let viewportHeight = 800;
  let viewInsets: VillageViewInsets = resolveVillageViewInsets(
    viewportWidth,
    viewportHeight
  );
  let cameraViewportReady = false;

  const applyCameraFocusOverview = (immediate: boolean): void => {
    const preset = resolveCameraFocusPreset(
      "overview",
      { width: viewportWidth, height: viewportHeight },
      viewInsets,
      camera.fov
    );
    targetYaw = preset.yaw;
    targetPitch = preset.pitch;
    targetDistance = THREE.MathUtils.clamp(preset.distance, minDistance, maxDistance);
    panGoal.set(
      THREE.MathUtils.clamp(preset.targetX, -panLimit, panLimit),
      0,
      THREE.MathUtils.clamp(preset.targetZ, -panLimit, panLimit)
    );
    if (immediate) {
      yaw = targetYaw;
      pitch = targetPitch;
      distance = targetDistance;
      panTarget.copy(panGoal);
    }
  };

  const applyCamera = (): void => {
    const cosPitch = Math.cos(pitch);
    camera.position.set(
      panTarget.x + distance * cosPitch * Math.sin(yaw),
      panTarget.y + distance * Math.sin(pitch),
      panTarget.z + distance * cosPitch * Math.cos(yaw)
    );
    camera.lookAt(panTarget);
  };

  // --- Scenery sync (place edits only, never per frame) --------------------
  const updateWashPlan = (state: VillageWorldState, nextPlan: VillagePlan): void => {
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

  const syncCoastBackdrop = (state: VillageWorldState): void => {
    const coastActive =
      resolvePlaceBackdrop(state).waterPresentation === "open-sea";
    coastBackdrop.sync(state);
    composer.setCoastBackdrop(coastActive);
    washUniforms.uRimStart.value = coastActive ? 999 : VILLAGE_RIM_START;
    washUniforms.uRimEnd.value = coastActive ? 1000 : VILLAGE_RIM_END;
    const waterPlane = meshLayer.group.getObjectByName("village-water-plane");
    if (waterPlane) waterPlane.visible = !coastActive;
  };

  const syncSceneryMeshes = (): void => {
    const state = runtime.getWorldState();
    const environment = runtime.getEnvironment();
    plan = resolveVillageScenePlan(state, environment);
    heightSampler = createTerrainHeightSampler(state);
    meshLayer.setSeason(resolvePresentation().season);
    updateWashPlan(state, plan);
    meshLayer.sync(state, plan);
    syncCoastBackdrop(state);
    lastEnvironmentRevision = environment.revision;
    lastEnvironmentFingerprint = environment.fingerprint;
    renderer.shadowMap.needsUpdate = true;
  };

  const syncSceneryDressing = (): void => {
    const state = runtime.getWorldState();
    fabricLayer.sync(state, plan, resolveFabric(state, plan));
    atmosphere.sync(state, plan);
    cliffsideFeatures.sync(state, plan);
    syncWallLayer();
    syncSettlementLayer();
    renderer.shadowMap.needsUpdate = true;
  };

  const syncScenery = (): void => {
    syncSceneryMeshes();
    syncSceneryDressing();
  };

  const hasBridgeAt = (gridX: number, gridZ: number): boolean =>
    plan.buildings.some(
      (building) =>
        building.kind === "bridge" &&
        building.x === Math.round(gridX) &&
        building.z === Math.round(gridZ)
    );

  const surfaceHeightAt = (gridX: number, gridZ: number): number => {
    if (hasBridgeAt(gridX, gridZ)) return BRIDGE_DECK_Y;
    return heightSampler(gridX, gridZ);
  };

  // --- Resident rigs (read core observation; presentation only) -----------
  const syncResidents = (
    observation: VillageObservationView,
    dt: number,
    simWorkerBusy: boolean,
    simSpeedScale = 1
  ): void => {
    const displaySimSeconds =
      runtime.getSimulationDisplaySeconds?.() ?? observation.timeSeconds;
    const observationLagSeconds = Math.max(
      0,
      displaySimSeconds - observation.timeSeconds
    );
    const seen = new Set<string>();
    for (const resident of observation.residents) {
      seen.add(resident.id);
      let record = rigs.get(resident.id);
      if (!record) {
        const rig = createCritterRig(resident.species, hashId(resident.id));
        const root = new THREE.Group();
        root.name = `village-resident-${resident.id}`;
        root.userData.simAgentId = resident.id;
        root.userData.agentId = resident.id;
        root.add(rig.group);
        const pail = new THREE.Mesh(pailGeo, pailMat);
        pail.name = "critter-water-pail";
        pail.visible = false;
        pail.castShadow = false;
        pail.receiveShadow = false;
        pail.position.set(0.15, 0.1, 0.08);
        root.add(pail);
        residentsRoot.add(root);
        record = {
          id: resident.id,
          rig,
          root,
          pail,
          pailVisible: false,
          walkPhase: 0,
          lastGridX: resident.x,
          lastGridZ: resident.z,
          load: "none",
          gesture: "none",
          lastObs: null,
          visualOffsetX: 0,
          visualOffsetZ: 0,
          offsetInitialized: false,
          displayGridX: resident.x,
          displayGridZ: resident.z,
          displayGridInitialized: false,
        };
        rigs.set(resident.id, record);
      }
      if (record.load !== resident.cargo) {
        record.load = resident.cargo;
        record.rig.setLoad(resident.cargo);
      }
      if (record.gesture !== resident.gesture) {
        record.gesture = resident.gesture;
        record.rig.setGesture(resident.gesture);
      }
      if (resident.gesture !== "none" && resident.workProgress !== null) {
        record.rig.setGesture(resident.gesture, resident.workProgress);
      }
      const extraTravelSeconds =
        observationLagSeconds +
        (simWorkerBusy ? workerExtrapolationSeconds : 0);
      const gridTarget = movingResidentGridTarget(resident, extraTravelSeconds);
      let targetGridX = gridTarget.x;
      let targetGridZ = gridTarget.z;
      if (!record.displayGridInitialized || dt <= 0) {
        record.displayGridX = targetGridX;
        record.displayGridZ = targetGridZ;
        record.displayGridInitialized = true;
      } else {
        const blended = blendVillageGridPosition(
          { x: record.displayGridX, z: record.displayGridZ },
          { x: targetGridX, z: targetGridZ },
          dt,
          simSpeedScale
        );
        record.displayGridX = blended.x;
        record.displayGridZ = blended.z;
      }

      const movedX = record.displayGridX - record.lastGridX;
      const movedZ = record.displayGridZ - record.lastGridZ;
      const movedDistance = Math.hypot(movedX, movedZ);
      if (movedDistance > 1e-4) {
        record.walkPhase += movedDistance * 3.6;
      }
      record.lastGridX = record.displayGridX;
      record.lastGridZ = record.displayGridZ;

      if (resident.moving) {
        const dirLength = Math.hypot(
          resident.directionX,
          resident.directionZ
        );
        if (dirLength > 1e-6) {
          const nx = resident.directionX / dirLength;
          const nz = resident.directionZ / dirLength;
          let rank = 0;
          for (const other of observation.residents) {
            if (
              other.id === resident.id ||
              other.id > resident.id ||
              !other.moving
            ) {
              continue;
            }
            const otherLength = Math.hypot(
              other.directionX,
              other.directionZ
            );
            if (!(otherLength > 1e-6)) continue;
            if (
              Math.abs(other.directionX / otherLength - nx) > 0.001 ||
              Math.abs(other.directionZ / otherLength - nz) > 0.001
            ) {
              continue;
            }
            const sameLocalLane =
              Math.abs(nx) > Math.abs(nz)
                ? Math.abs(other.z - resident.z) < 0.01 &&
                  Math.abs(other.x - resident.x) < 0.75
                : Math.abs(other.x - resident.x) < 0.01 &&
                  Math.abs(other.z - resident.z) < 0.75;
            if (sameLocalLane) rank += 1;
          }
          computeVillageLaneOffset(
            nx,
            nz,
            visualTarget,
            rank % 2,
            Math.min(1, Math.floor(rank / 2)) * 0.16
          );
        } else {
          computeVillageLaneOffset(0, 0, visualTarget);
        }
      }
      let workTargetYaw: number | null = null;
      if (!resident.moving) {
        const cellX = Math.round(resident.x);
        const cellZ = Math.round(resident.z);
        let stationCount = 0;
        let stationIndex = 0;
        for (const other of observation.residents) {
          if (other.moving) continue;
          if (
            Math.round(other.x) !== cellX ||
            Math.round(other.z) !== cellZ
          ) {
            continue;
          }
          if (other.id < resident.id) stationIndex += 1;
          stationCount += 1;
        }
        computeVillageSlotOffset(stationIndex, stationCount, visualTarget);
        if (
          resident.activity === "working" ||
          resident.harvesting === true ||
          resident.watering === true
        ) {
          const rawSiteId =
            (resident.watering === true ? resident.wateringSiteId : null) ??
            resident.workSiteId;
          if (rawSiteId) {
            const match = /:(\d+),(\d+)$/.exec(rawSiteId);
            if (match) {
              const targetX = Number(match[1]);
              const targetZ = Number(match[2]);
              const dx = targetX - cellX;
              const dz = targetZ - cellZ;
              const dist = Math.hypot(dx, dz);
              if (dist > 0.01 && dist <= 1.55) {
                visualTarget.x += (dx / dist) * 0.36;
                visualTarget.z += (dz / dist) * 0.36;
                workTargetYaw = Math.atan2(dx, dz);
              }
            }
          }
        }
      }
      if (!record.offsetInitialized || dt <= 0) {
        record.visualOffsetX = visualTarget.x;
        record.visualOffsetZ = visualTarget.z;
        record.offsetInitialized = true;
      } else {
        const blend = 1 - Math.exp(-dt * VILLAGE_OFFSET_BLEND_RATE);
        record.visualOffsetX +=
          (visualTarget.x - record.visualOffsetX) * blend;
        record.visualOffsetZ +=
          (visualTarget.z - record.visualOffsetZ) * blend;
      }
      const [wx, , wz] = gridToWorld(
        record.displayGridX,
        record.displayGridZ,
        GRID_SIZE
      );
      const wy = villageResidentSurfaceHeight(
        record.displayGridX,
        record.displayGridZ,
        surfaceHeightAt,
        { onBridge: resident.onBridge }
      );
      record.root.position.set(
        wx + record.visualOffsetX * TILE_SIZE,
        wy + 0.02,
        wz + record.visualOffsetZ * TILE_SIZE
      );
      record.root.rotation.y = workTargetYaw ?? resident.yaw;
      const speed =
        dt > 1e-4 && resident.moving
          ? Math.min(4, movedDistance / dt)
          : 0;
      const moving = resident.moving || speed > 0.05;
      const watering = resident.watering === true;
      const carryingWater = resident.carryingWater === true;
      const pailVisible =
        carryingWater ||
        (watering &&
          (resident.pailPose === "carry" || resident.pailPose === "pour"));
      if (record.pailVisible !== pailVisible) {
        record.pailVisible = pailVisible;
        record.pail.visible = pailVisible;
      }
      if (pailVisible) {
        if (resident.pailPose === "pour") {
          record.pail.position.set(0.17, 0.18, 0.23);
          record.pail.rotation.set(0.95, 0, 0.22);
        } else {
          record.pail.position.set(0.15, 0.15, 0.1);
          record.pail.rotation.set(0, 0, 0.16);
        }
      }
      record.root.userData.activity = resident.activity;
      record.root.userData.occupancy = resident.occupancy;
      record.root.userData.watering = watering;
      record.root.userData.carryingWater = carryingWater;
      record.root.userData.pailVisible = pailVisible;
      record.root.userData.pailPose = resident.pailPose ?? null;
      const socializing = resident.socializing === true;
      const isIdleIndoors =
        resident.activity === "resting" &&
        !resident.moving &&
        !watering &&
        !carryingWater &&
        resident.harvesting !== true &&
        !socializing;
      record.rig.setPose(
        record.walkPhase,
        0,
        moving,
        false,
        dt,
        socializing,
        speed,
        resident.harvesting === true || resident.activity === "working"
      );
      record.root.visible = !isIdleIndoors;
      record.lastObs = resident;
    }
    for (const [id, record] of rigs) {
      if (seen.has(id)) continue;
      disposeRigRecord(record);
      rigs.delete(id);
    }
  };

  // --- Status ---------------------------------------------------------------
  let elapsed = 0;
  let lastStatusAt = -Infinity;
  let statusDirty = true;
  const computeWorkLabel = (
    observation: VillageObservationView
  ): string | null =>
    villageHudBuildingTowardLabel({
      bridgeOpen: observation.graph.bridgeOpen,
      housingPressure: observation.housing?.pressure,
      opportunities: observation.opportunities,
      workSites: observation.workSites,
    });
  const computeActivityHeadline = (
    observation: VillageObservationView
  ): string | null => activityHeadlineFromResidents(observation.residents);
  const emitStatus = (): void => {
    const observation = latestObservation;
    const state = runtime.getWorldState();
    let carryingCount = 0;
    for (const resident of observation.residents) {
      if (resident.cargo !== "none" || resident.cargoAmount > 0) carryingCount += 1;
    }
    const presentationStatus = resolvePresentation();
    options.onStatus({
      seed: observation.seed,
      preset: state.preset ?? DEFAULT_VILLAGE_LAYOUT_ID,
      layoutLabel: villageLayoutLabel(runtime.getLayout()),
      shortageArchetype: state.shortageArchetype ?? null,
      shortageLabel: state.shortageLabel ?? null,
      simTime: observation.timeSeconds,
      simSpeed,
      tool,
      hudHidden,
      ecosystem: ecosystemEnabled,
      landscape: landscapeEnabled,
      emergent: emergentEnabled,
      bridgeOpen: observation.graph.bridgeOpen,
      bridgeCell: bridgeCellFromObservation(observation),
      canUndo: runtime.canUndo(),
      canRedo: runtime.canRedo(),
      residentCount: observation.residents.length,
      walkingCount: countVillageWalkingResidents(observation.residents),
      censusPopulation:
        observation.core &&
        typeof observation.core === "object" &&
        observation.core !== null &&
        "population" in observation.core &&
        observation.core.population &&
        typeof observation.core.population === "object" &&
        "census" in observation.core.population &&
        typeof observation.core.population.census === "number"
          ? observation.core.population.census
          : observation.residents.length,
      trades: [
        ...new Set(
          (runtime.getWorldState().placements ?? [])
            .map((placement) => VILLAGE_TRADE_BY_PLACEMENT_KIND[placement.kind])
            .filter((trade): trade is string => typeof trade === "string")
        ),
      ],
      carryingCount,
      deliveries: observation.deliveries,
      workLabel: computeWorkLabel(observation),
      activityHeadline: computeActivityHeadline(observation),
      graphSummary: observation.graph.summary,
      hoverLabel,
      presentationSeasonLabel: presentationStatus.seasonLabel,
      presentationDayPhase: presentationStatus.dayPhaseLabel,
      presentationTimeOfDay: timeOfDay,
      autoAdvanceSeasons,
      presentationDusk,
    });
    lastStatusAt = elapsed;
    statusDirty = false;
  };

  const refreshSimulation = (): void => {
    const epoch = runtime.getSimulationObservationEpoch?.() ?? 0;
    const workerBusy = runtime.isSimWorkerStepInFlight?.() ?? false;
    if (epoch === lastSimObservationEpoch && !workerBusy) {
      return;
    }
    if (epoch !== lastSimObservationEpoch) {
      workerExtrapolationSeconds = 0;
    }
    lastSimObservationEpoch = epoch;
    latestObservation = runtime.getObservation();
  };

  // --- Input ---------------------------------------------------------------
  const gestureState = createVillageGestureState();
  const pointerNdc = new THREE.Vector2(0, 0);
  let hoverActive = false;
  let hoverCell: VillageCell | null = null;
  const raycaster = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const rayHit = new THREE.Vector3();

  const screenToNdc = (clientX: number, clientY: number): void => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  };

  const gridOrigin = gridToWorld(0, 0, GRID_SIZE, 0);
  const gridStepX = gridToWorld(1, 0, GRID_SIZE, 0);
  const gridStepZ = gridToWorld(0, 1, GRID_SIZE, 0);
  const stepX = gridStepX[0] - gridOrigin[0] || TILE_SIZE;
  const stepZ = gridStepZ[2] - gridOrigin[2] || TILE_SIZE;

  const hoveredCell = (): VillageCell | null => {
    if (!hoverActive) return null;
    raycaster.setFromCamera(pointerNdc, camera);
    groundPlane.constant = 0;
    if (!raycaster.ray.intersectPlane(groundPlane, rayHit)) return null;
    const gx = Math.round((rayHit.x - gridOrigin[0]) / stepX);
    const gz = Math.round((rayHit.z - gridOrigin[2]) / stepZ);
    if (!runtime.getWorld().inBounds(gx, gz)) return null;
    return { x: gx, z: gz };
  };

  const previewAnyPlacement = (
    kind: string,
    cell: VillageCell
  ): VillagePlacementPreview | null => {
    try {
      return runtime.previewPlacement(
        kind as unknown as Parameters<VillageRuntime["previewPlacement"]>[0],
        { x: cell.x, z: cell.z } as VillageCell
      );
    } catch (error) {
      return {
        kind: kind as VillagePlacementPreview["kind"],
        cell: { x: cell.x, z: cell.z },
        placement: null,
        errors: [
          {
            placementId: null,
            cell: { x: cell.x, z: cell.z },
            code: "unavailable",
            message:
              error instanceof Error
                ? error.message
                : "Placement tool unavailable in this runtime",
          },
        ],
      };
    }
  };

  const computeHoverLabel = (cell: VillageCell): string | null => {
    const state = runtime.getWorldState();
    const terrain = state.terrain[cell.z]?.[cell.x];
    if (!terrain) return null;
    const height = runtime.getWorld().getHeight(cell.x, cell.z);
    const existing = findPlacementAtCell(state.placements ?? [], cell);
    if (tool === "look") {
      if (existing) {
        if (existing.kind === "bridge") {
          const crossing =
            existing.variant === "rope" ? "Rope crossing" : "Stone crossing";
          return existing.status === "damaged"
            ? `${crossing} (damaged)`
            : crossing;
        }
        return structureToolLabel(existing.kind as string) ?? "Structure";
      }
      if (height > 0) {
        return "Raised block";
      }
      const kind = terrain.kind;
      return kind.charAt(0).toUpperCase() + kind.slice(1);
    }

    if (tool === "clear") {
      if (existing) {
        if (existing.kind === "bridge") {
          const crossing =
            existing.variant === "rope" ? "Rope crossing" : "Stone crossing";
          return existing.status === "damaged"
            ? `${crossing} is damaged · tap again to clear it`
            : `${crossing} · tap to damage it`;
        }
        const name = structureToolLabel(existing.kind as string) ?? "Structure";
        return `${name} · tap to clear it`;
      }
      return height > 0
        ? "Raised block · tap to lower it"
        : "Nothing to clear here";
    }

    if (tool === "meadow" || tool === "hill" || tool === "water") {
      if (existing) return "Clear the structure here first";
      if (tool === "meadow") return "Tap to paint a meadow";
      if (tool === "hill") return "Tap to raise a hill";
      return "Tap to paint water";
    }

    if (existing) {
      if (existing.kind === "bridge") {
        const crossing =
          existing.variant === "rope" ? "Rope crossing" : "Stone crossing";
        return existing.status === "damaged"
          ? `${crossing} (damaged)`
          : crossing;
      }
      return structureToolLabel(existing.kind as string) ?? "Structure";
    }

    if (tool === "crossing") {
      if (terrain.kind !== "water") {
        return height > 0
          ? "Crossings need open water — tap Clear to lower this block"
          : "Crossings need water between two walkable banks";
      }
      const opportunity = latestObservation.opportunities.find(
        (entry) =>
          (entry.markerCell ?? entry.cell).x === cell.x &&
          (entry.markerCell ?? entry.cell).z === cell.z
      );
      if (opportunity) {
        if (opportunity.selected) {
          return `${storybookVillageWorkLabel(
            opportunity.label,
            opportunity.progress
          )} · residents at work`;
        }
        return "A crossing could help here · awaits a useful journey";
      }
      const preview = runtime.previewBridge(cell);
      if (!preview.placement || preview.errors.length > 0) {
        const reason = preview.errors[0]?.message ?? "Invalid bridge endpoints";
        return `Cannot place a crossing: ${reason}`;
      }
      return "Tap to span a rope crossing";
    }
    if (tool === "road" || tool === "wall") {
      const name = tool === "road" ? "Road" : "Wall";
      if (terrain.kind === "water") {
        return `Needs cleared land to lay a ${name.toLowerCase()}`;
      }
      const preview = previewAnyPlacement(tool, cell);
      if (!preview || !preview.placement || preview.errors.length > 0) {
        const reason =
          preview?.errors[0]?.message ?? "Invalid placement";
        return `Cannot place ${name}: ${reason}`;
      }
      return tool === "road" ? "Tap to lay a road" : "Tap to build a wall";
    }
    const structureName = structureToolLabel(tool);
    if (structureName) {
      if (terrain.kind === "water" && tool !== "dock") {
        return `Needs cleared land to raise a ${structureName.toLowerCase()}`;
      }
      const preview = runtime.previewStructure(
        tool as "cottage" | "garden" | "store" | "dock",
        cell
      );
      if (!preview.placement || preview.errors.length > 0) {
        const reason =
          preview.errors[0]?.message ?? "Invalid placement";
        return `Cannot place ${structureName.toLowerCase()}: ${reason}`;
      }
      if (tool === "garden") return "Tap to plant a garden";
      if (tool === "store") return "Tap to raise a storehouse";
      if (tool === "dock") return "Tap to build a dock";
      return "Tap to raise a cottage";
    }
    return null;
  };

  const updateHover = (cell: VillageCell | null): void => {
    const key = cell ? `${tool}:${coordKey(cell.x, cell.z)}` : null;
    if (key === hoverCacheKey) return;
    hoverCacheKey = key;
    const next = cell ? computeHoverLabel(cell) : null;
    if (next !== hoverLabel) {
      hoverLabel = next;
      statusDirty = true;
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
    const state = runtime.getWorldState();
    const terrain = state.terrain[cell.z]?.[cell.x];
    if (!terrain) {
      ghost.visible = false;
      return;
    }
    const height = runtime.getWorld().getHeight(cell.x, cell.z);
    const [gx, gy, gz] = gridToWorld(
      cell.x,
      cell.z,
      GRID_SIZE,
      terrain.elevation ?? 0
    );
    if (tool === "look") {
      ghost.visible = false;
      return;
    }
    if (tool === "clear") {
      const existing = findPlacementAtCell(state.placements ?? [], cell);
      if (!existing && height <= 0) {
        ghost.visible = false;
        return;
      }
      ghost.visible = true;
      ghost.rotation.y = 0;
      ghost.scale.set(1, 1, 1);
      ghost.position.set(gx, gy + (height + 0.5) * TILE_SIZE + TILE_SIZE * 0.02, gz);
      ghostSolidMat.color.setHex(0xd98f7a);
      ghostSolidMat.opacity = 0.18;
      ghostEdgesMat.color.setHex(0x9c5a48);
      return;
    }
    if (tool === "water") {
      ghost.visible = true;
      ghost.rotation.y = 0;
      ghost.scale.set(1, 1, 1);
      ghost.position.set(gx, gy + (height + 0.5) * TILE_SIZE + TILE_SIZE * 0.02, gz);
      ghostSolidMat.color.setHex(0xa9d2df);
      ghostSolidMat.opacity = 0.24;
      ghostEdgesMat.color.setHex(0x4f7f95);
      return;
    }
    if (tool === "meadow") {
      ghost.visible = true;
      ghost.rotation.y = 0;
      ghost.scale.set(1, 1, 1);
      ghost.position.set(gx, gy + (height + 0.5) * TILE_SIZE + TILE_SIZE * 0.02, gz);
      ghostSolidMat.color.setHex(0xb9d49a);
      ghostSolidMat.opacity = 0.22;
      ghostEdgesMat.color.setHex(0x6f8a52);
      return;
    }
    if (tool === "hill") {
      ghost.visible = true;
      ghost.rotation.y = 0;
      ghost.scale.set(1, 1, 1);
      ghost.position.set(gx, gy + (height + 0.5) * TILE_SIZE + TILE_SIZE * 0.02, gz);
      ghostSolidMat.color.setHex(0xd8bd86);
      ghostSolidMat.opacity = 0.24;
      ghostEdgesMat.color.setHex(0x8a6a3c);
      return;
    }
    if (tool === "road" || tool === "wall") {
      const existing = findPlacementAtCell(state.placements ?? [], cell);
      const preview =
        existing === undefined ? previewAnyPlacement(tool, cell) : null;
      const resolved =
        preview && preview.placement && preview.errors.length === 0
          ? preview.placement
          : null;
      const canPlace = existing === undefined && resolved !== null;
      const surfaceY = heightSampler(cell.x, cell.z);
      ghost.visible = true;
      ghost.position.set(
        gx,
        Math.max(surfaceY, gy) +
          (tool === "road" ? 0.02 : 0.27) +
          (tool === "road" ? 0 : 0.02),
        gz
      );
      ghost.rotation.y = placementRotation(preview);
      if (tool === "road") {
        ghost.scale.set(0.94, 0.08, 0.94);
      } else {
        ghost.scale.set(0.86, 0.56, 0.2);
      }
      ghostSolidMat.color.setHex(canPlace ? 0xf8e4b0 : 0xd98f7a);
      ghostSolidMat.opacity = canPlace ? 0.22 : 0.12;
      ghostEdgesMat.color.setHex(canPlace ? 0x8a6a3c : 0x9c5a48);
      return;
    }
    if (tool === "crossing") {
      if (terrain.kind !== "water") {
        ghost.visible = false;
        return;
      }
      const placement = findBridgePlacementAtCell(state.placements ?? [], cell);
      const preview = placement ? null : runtime.previewBridge(cell);
      const resolved = placement
        ? null
        : preview && preview.placement && preview.errors.length === 0
          ? preview.placement
          : null;
      ghost.visible = true;
      ghost.position.set(gx, BRIDGE_DECK_Y, gz);
      ghost.rotation.y = resolved?.yaw ?? 0;
      ghost.scale.set(1, 0.12, resolved?.span ?? 1.22);
      const canPlace = placement !== null || resolved !== null;
      ghostSolidMat.color.setHex(canPlace ? 0xf8e4b0 : 0xd98f7a);
      ghostSolidMat.opacity = canPlace ? 0.24 : 0.12;
      ghostEdgesMat.color.setHex(canPlace ? 0x8a6a3c : 0x9c5a48);
      return;
    }
    if (!isVillagePlayerStructureTool(tool)) return;
    const structureKind = tool;
    const existing = findPlacementAtCell(state.placements ?? [], cell);
    const preview =
      existing || terrain.kind === "water"
        ? null
        : runtime.previewStructure(structureKind, cell);
    const resolved =
      preview && preview.placement && preview.errors.length === 0
        ? preview.placement
        : null;
    const canPlace = existing === undefined && resolved !== null;
    ghost.visible = true;
    ghost.position.set(
      gx,
      gy + (height + 0.5) * TILE_SIZE + TILE_SIZE * 0.02,
      gz
    );
    ghost.rotation.y = resolved
      ? Math.PI / 2 - resolved.facing
      : 0;
    const footprint =
      VILLAGE_STRUCTURE_DEFINITIONS[structureKind].footprintHeight;
    ghost.scale.set(1, structureKind === "store" ? 1.35 : 0.55 + footprint * 0.35, 1);
    ghostSolidMat.color.setHex(canPlace ? 0xf8e4b0 : 0xd98f7a);
    ghostSolidMat.opacity = canPlace ? 0.22 : 0.12;
    ghostEdgesMat.color.setHex(canPlace ? 0x8a6a3c : 0x9c5a48);
  };

  const afterPlaceEdit = (cell: VillageCell): void => {
    syncScenery();
    lastWorldVersion = runtime.getWorldState().version;
    refreshSimulation();
    syncLandscapeLayers();
    syncOpportunityMarkers(latestObservation);
    syncSmartObjects(latestObservation);
    syncResidents(latestObservation, 0, false);
    hoverCacheKey = "\u0000";
    updateHover(cell);
    statusDirty = true;
    emitStatus();
  };

  const placeStructureAt = (
    kind: StructurePlacementKind,
    cell: VillageCell
  ): void => {
    if (kind === "road" || kind === "wall") return;
    if (!runtime.placeStructure(kind, cell)) return;
    afterPlaceEdit(cell);
  };

  const placeExplicitAt = (
    kind: "road" | "wall",
    cell: VillageCell
  ): void => {
    try {
      if (
        !runtime.placePlacement(
          kind as unknown as Parameters<VillageRuntime["placePlacement"]>[0],
          cell
        )
      ) {
        return;
      }
    } catch {
      return;
    }
    afterPlaceEdit(cell);
  };

  const demolishGenericAt = (cell: VillageCell): void => {
    if (!runtime.demolishAt(cell.x, cell.z)) return;
    afterPlaceEdit(cell);
  };

  const placeBridgeAt = (cell: VillageCell): void => {
    if (!runtime.placeBridge(cell, { variant: "rope" })) return;
    afterPlaceEdit(cell);
  };

  const damageBridgeAt = (cell: VillageCell): void => {
    if (!runtime.damageBridgeAt(cell.x, cell.z)) return;
    afterPlaceEdit(cell);
  };

  const eraseAt = (cell: VillageCell): void => {
    if (!runtime.eraseAt(cell.x, cell.z)) return;
    afterPlaceEdit(cell);
  };

  const paintAt = (cell: VillageCell, kind: VillagePaintKind): void => {
    if (!runtime.paintTerrainAt(cell.x, cell.z, kind)) return;
    afterPlaceEdit(cell);
  };

  const demolishBridgeAt = (cell: VillageCell): void => {
    if (!runtime.demolishBridgeAt(cell.x, cell.z)) return;
    afterPlaceEdit(cell);
  };

  const demolishStructureAt = (cell: VillageCell): void => {
    if (!runtime.demolishStructureAt(cell.x, cell.z)) return;
    afterPlaceEdit(cell);
  };

  const handlePointerDown = (event: PointerEvent): void => {
    const result = beginVillagePointer(gestureState, {
      id: event.pointerId,
      pointerType: event.pointerType,
      button: event.button,
      clientX: event.clientX,
      clientY: event.clientY,
      shiftKey: event.shiftKey,
    });
    if (!result.accepted) return;
    screenToNdc(event.clientX, event.clientY);
    hoverActive = true;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture failures from synthetic events.
    }
  };

  const handlePointerMove = (event: PointerEvent): void => {
    screenToNdc(event.clientX, event.clientY);
    hoverActive = true;
    const effect = moveVillagePointer(gestureState, {
      id: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
    });
    if (!effect || !effect.moved) return;
    if (effect.zoomScale !== 1) {
      targetDistance = applyVillagePinchZoom(
        targetDistance,
        effect.zoomScale,
        minDistance,
        maxDistance
      );
    }
    if (effect.panDx !== 0 || effect.panDy !== 0) {
      const nextPan = applyVillagePanDelta(
        { x: panGoal.x, z: panGoal.z },
        panTarget.x - camera.position.x,
        panTarget.z - camera.position.z,
        effect.panDx,
        effect.panDy,
        distance,
        panLimit
      );
      panGoal.x = nextPan.x;
      panGoal.z = nextPan.z;
    }
    if (effect.orbitDx !== 0 || effect.orbitDy !== 0) {
      const nextOrbit = applyVillageOrbitDelta(
        targetYaw,
        targetPitch,
        effect.orbitDx,
        effect.orbitDy
      );
      targetYaw = nextOrbit.yaw;
      targetPitch = nextOrbit.pitch;
    }
  };

  const finishPointer = (event: PointerEvent, cancelled: boolean): void => {
    const result = endVillagePointer(
      gestureState,
      event.pointerId,
      cancelled
    );
    if (!result) return;
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release failures.
    }
    if (!result.clicked) return;
    const pointer = result.pointer;
    screenToNdc(event.clientX, event.clientY);
    const cell = hoveredCell() ?? hoverCell;
    if (!cell) return;
    const state = runtime.getWorldState();
    const placement = findPlacementAtCell(state.placements ?? [], cell);
    const terrain = state.terrain[cell.z]?.[cell.x];
    const clearAtCell = (
      targetCell: VillageCell,
      shiftKey: boolean,
      targetPlacement: ReturnType<typeof findPlacementAtCell>
    ): void => {
      if (targetPlacement?.kind === "bridge") {
        if (shiftKey || targetPlacement.status === "damaged") {
          demolishBridgeAt(targetCell);
        } else {
          damageBridgeAt(targetCell);
        }
      } else if (targetPlacement) {
        const existingKind = targetPlacement.kind as string;
        if (existingKind === "road" || existingKind === "wall") {
          demolishGenericAt(targetCell);
        } else {
          demolishStructureAt(targetCell);
        }
      } else {
        eraseAt(targetCell);
      }
    };
    if (pointer.button === 2) {
      clearAtCell(cell, event.shiftKey, placement);
      return;
    }
    if (tool === "look") return;
    if (tool === "clear") {
      if (pointer.button !== 0) return;
      clearAtCell(cell, event.shiftKey, placement);
      return;
    }
    if (tool === "meadow" || tool === "hill" || tool === "water") {
      if (pointer.button !== 0) return;
      paintAt(cell, tool);
      return;
    }
    if (pointer.button === 0) {
      if (event.shiftKey) {
        eraseAt(cell);
      } else if (tool === "crossing") {
        if (terrain?.kind === "water" && !placement) {
          placeBridgeAt(cell);
        }
      } else if (tool === "road" || tool === "wall") {
        if (!placement) placeExplicitAt(tool, cell);
      } else if (isVillagePlayerStructureTool(tool)) {
        if (!placement) placeStructureAt(tool, cell);
      }
    }
  };

  const handlePointerUp = (event: PointerEvent): void => {
    finishPointer(event, false);
  };

  const handlePointerCancel = (event: PointerEvent): void => {
    finishPointer(event, true);
  };

  const handlePointerLeave = (): void => {
    if (gestureState.pointers.size === 0) {
      hoverActive = false;
      pointerNdc.set(0, 0);
      ghost.visible = false;
      hoverCell = null;
      updateHover(null);
    }
  };

  const handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    targetDistance = applyVillageWheelZoom(
      targetDistance,
      event.deltaY,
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
    const width = Math.max(
      1,
      Math.floor(rect.width || canvas.clientWidth || window.innerWidth)
    );
    const height = Math.max(
      1,
      Math.floor(rect.height || canvas.clientHeight || window.innerHeight)
    );
    viewportWidth = width;
    viewportHeight = height;
    const compact = isCompactVillageViewport(width);
    viewInsets = resolveVillageViewInsets(width, height);
    const pixelRatio = resolveVillagePixelRatio(
      window.devicePixelRatio || 1,
      width,
      height,
      compact
    );
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    composer.setSize(width, height, pixelRatio);
    camera.aspect = width / height;
    const offsetY = resolveViewOffsetY(viewInsets);
    if (Math.abs(offsetY) > 0.01) {
      camera.setViewOffset(width, height, 0, offsetY, width, height);
    } else {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
    if (!cameraViewportReady) {
      cameraViewportReady = true;
      applyCameraFocusOverview(true);
    }
  };
  const resizeObserver =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => resize())
      : null;
  resizeObserver?.observe(canvas);
  window.addEventListener("resize", resize);
  resize();

  // --- On-demand camera / visibility evidence ------------------------------
  const visibilityRaycaster = new THREE.Raycaster();
  const visibilityDirection = new THREE.Vector3();
  const visibilityForward = new THREE.Vector3();
  const visibilityNdc = new THREE.Vector3();
  const visibilityBox = new THREE.Box3();
  const visibilityCenter = new THREE.Vector3();

  const collectCameraEvidence = (): LiveEvidenceCamera => ({
    focus: "overview",
    position: {
      x: camera.position.x,
      y: camera.position.y,
      z: camera.position.z,
    },
    target: { x: panTarget.x, y: panTarget.y, z: panTarget.z },
    yaw,
    pitch,
    distance,
    fov: camera.fov,
    viewport: { width: viewportWidth, height: viewportHeight },
    viewOffsetY: resolveViewOffsetY(viewInsets),
  });

  const collectVisibility = (
    cameraEvidence: LiveEvidenceCamera = collectCameraEvidence()
  ): LiveSceneVisibilityInspection => {
    const subjects: LiveSubjectVisibilityEvidence[] = [];
    camera.getWorldDirection(visibilityForward);
    const visibleRecords = new Map<string, ResidentRigRecord>();
    for (const [id, record] of rigs) {
      if (record.root.visible) visibleRecords.set(id, record);
    }
    for (const resident of latestObservation.residents) {
      const record = visibleRecords.get(resident.id);
      const object = record?.root ?? null;
      let worldPosition: { x: number; y: number; z: number } | null = null;
      if (object) {
        object.updateWorldMatrix(true, true);
        visibilityBox.setFromObject(object);
        if (!visibilityBox.isEmpty()) {
          visibilityBox.getCenter(visibilityCenter);
          worldPosition = {
            x: visibilityCenter.x,
            y: visibilityCenter.y,
            z: visibilityCenter.z,
          };
        } else {
          object.getWorldPosition(visibilityCenter);
          worldPosition = {
            x: visibilityCenter.x,
            y: visibilityCenter.y + 0.12,
            z: visibilityCenter.z,
          };
        }
      }
      let occlusion: LiveEvidenceOcclusion = "unknown";
      let occluder: string | null = null;
      let occlusionReason: string | null = null;
      let ndc: { x: number; y: number; z: number } | null = null;
      let inFront = false;
      if (worldPosition) {
        const toPoint = {
          x: worldPosition.x - camera.position.x,
          y: worldPosition.y - camera.position.y,
          z: worldPosition.z - camera.position.z,
        };
        inFront =
          toPoint.x * visibilityForward.x +
            toPoint.y * visibilityForward.y +
            toPoint.z * visibilityForward.z >
          0.01;
        visibilityNdc.set(worldPosition.x, worldPosition.y, worldPosition.z);
        visibilityNdc.project(camera);
        if (
          Number.isFinite(visibilityNdc.x) &&
          Number.isFinite(visibilityNdc.y) &&
          Number.isFinite(visibilityNdc.z)
        ) {
          ndc = { x: visibilityNdc.x, y: visibilityNdc.y, z: visibilityNdc.z };
        }
      }
      if (!object) {
        occlusionReason = "subject object unavailable for occlusion probe";
      } else if (!worldPosition) {
        occlusionReason = "missing subject world position";
      } else {
        const distanceToPoint = Math.hypot(
          worldPosition.x - camera.position.x,
          worldPosition.y - camera.position.y,
          worldPosition.z - camera.position.z
        );
        if (!(distanceToPoint > 0.08)) {
          occlusionReason = "subject too close for occlusion probe";
        } else if (inFront) {
          try {
            visibilityDirection
              .set(
                worldPosition.x - camera.position.x,
                worldPosition.y - camera.position.y,
                worldPosition.z - camera.position.z
              )
              .normalize();
            visibilityRaycaster.set(camera.position, visibilityDirection);
            visibilityRaycaster.near = 0.02;
            visibilityRaycaster.far = Math.max(0.02, distanceToPoint - 0.04);
            const hits = visibilityRaycaster.intersectObjects(scene.children, true);
            let blockedBy: string | null = null;
            for (const hit of hits) {
              if (isDescendantOf(hit.object, object)) continue;
              if (!isOccluderCandidate(hit.object)) continue;
              blockedBy = hit.object.name || hit.object.type;
              break;
            }
            if (blockedBy) {
              occlusion = "occluded";
              occluder = blockedBy;
            } else {
              occlusion = "clear";
            }
          } catch (error) {
            occlusion = "unknown";
            occlusionReason =
              error instanceof Error
                ? `occlusion probe failed: ${error.message}`
                : "occlusion probe failed";
          }
        }
      }
      const identity: LiveEvidenceIdentity = {
        key: `resident:${resident.id}`,
        kind: "resident",
        simAgentId: resident.id,
        name: resident.name,
        species: resident.species,
        role: resident.workSiteId ?? resident.activity,
        roles: [resident.activity, `work:${resident.workSiteId ?? "none"}`],
        sites: resident.workSiteId ? [resident.workSiteId] : [],
      };
      subjects.push(
        classifyLiveVisibility({
          id: `resident:${resident.id}`,
          kind: "actor",
          label: `Resident ${resident.name}`,
          identity,
          worldPosition,
          cameraPosition: cameraEvidence.position,
          ndc,
          viewport: cameraEvidence.viewport,
          subjectVisible: Boolean(object && isObjectEffectivelyVisible(object)),
          inFront,
          occlusion,
          occluder,
          occlusionReason,
        })
      );
    }
    return { camera: cameraEvidence, subjects };
  };

  const buildRenderedResidents = (): VillageRenderedResident[] => {
    const rendered: VillageRenderedResident[] = [];
    for (const resident of latestObservation.residents) {
      const record = rigs.get(resident.id);
      const root = record?.root;
      rendered.push({
        id: resident.id,
        name: resident.name,
        species: resident.species,
        x: root?.position.x ?? 0,
        y: root?.position.y ?? 0,
        z: root?.position.z ?? 0,
        gridX: resident.x,
        gridZ: resident.z,
        yaw: resident.yaw,
        moving: resident.moving,
        activity: resident.activity,
        occupancy: {
          purpose: resident.occupancy.purpose,
          nodeId: resident.occupancy.nodeId,
          present: resident.occupancy.present,
          isHome: resident.occupancy.isHome,
        },
        cargo: resident.cargo,
        cargoLabel: resident.cargoLabel,
        cargoAmount: resident.cargoAmount,
        gesture: resident.gesture,
        workSiteId: resident.workSiteId,
        workAction: resident.workAction,
        workProgress: resident.workProgress,
        onBridge: resident.onBridge,
        waiting: resident.waiting,
        watering: resident.watering === true,
        carryingWater: resident.carryingWater === true,
        pailPose: resident.pailPose ?? null,
        pailVisible: Boolean(record?.pailVisible),
        visible: Boolean(root && isObjectEffectivelyVisible(root)),
      });
    }
    return rendered;
  };

  let rafId = 0;
  let initialSceneReady = false;
  let bootstrapPhase = 0;
  let lastFrameSeconds = 0;
  let lastBridgeOpen = latestObservation.graph.bridgeOpen;
  let lastDeliveryCount = latestObservation.deliveries;

  const advanceBootstrap = (): void => {
    if (initialSceneReady) return;
    if (bootstrapPhase === 0) {
      syncSceneryMeshes();
    } else if (bootstrapPhase === 1) {
      syncSceneryDressing();
    } else if (bootstrapPhase === 2) {
      refreshSimulation();
      syncLandscapeLayers();
      syncOpportunityMarkers(latestObservation);
      syncSmartObjects(latestObservation);
    } else if (bootstrapPhase === 3) {
      syncResidents(latestObservation, 0, false);
      applyCamera();
      initialSceneReady = true;
      options.onReady?.();
    }
    if (!initialSceneReady) bootstrapPhase += 1;
  };

  const tick = (nowMs: number): void => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    if (!initialSceneReady) {
      advanceBootstrap();
    }
    renderer.info.reset();
    const nowSeconds = nowMs / 1000;
    const rawDt = lastFrameSeconds > 0 ? nowSeconds - lastFrameSeconds : 0;
    lastFrameSeconds = nowSeconds;
    if (rawDt > 0) perf.recordFrame(rawDt * 1000);
    perf.begin("update");
    const dt = Math.max(0, Math.min(0.05, rawDt));
    elapsed += dt;

    const damp = 1 - Math.exp(-dt * 10);
    yaw += (targetYaw - yaw) * damp;
    pitch += (targetPitch - pitch) * damp;
    distance += (targetDistance - distance) * damp;
    panTarget.lerp(panGoal, 1 - Math.exp(-dt * 9));
    applyCamera();

    let simWorkerBusy = runtime.isSimWorkerStepInFlight?.() ?? false;
    if (initialSceneReady && simSpeed > 0) {
      runtime.advance(dt * simSpeed);
    }
    simWorkerBusy = runtime.isSimWorkerStepInFlight?.() ?? false;
    if (simWorkerBusy && simSpeed > 0) {
      workerExtrapolationSeconds += dt * simSpeed;
    } else {
      workerExtrapolationSeconds = 0;
    }
    const worldVersion = runtime.getWorldState().version;
    const environment = runtime.getEnvironment();
    if (
      worldVersion !== lastWorldVersion ||
      environment.revision !== lastEnvironmentRevision ||
      environment.fingerprint !== lastEnvironmentFingerprint
    ) {
      lastWorldVersion = worldVersion;
      syncScenery();
    }
    refreshSimulation();
    syncLandscapeLayers();
    syncOpportunityMarkers(latestObservation);
    syncSmartObjects(latestObservation);
    syncResidents(
      latestObservation,
      simSpeed > 0 && rawDt > 0 ? Math.min(0.05, rawDt) : 0,
      simWorkerBusy,
      simSpeed
    );

    if (activeSmartObjectFlames.length > 0) {
      hearthEmberMat.emissiveIntensity =
        0.95 + Math.sin(elapsed * 5.4) * 0.22;
      for (let index = 0; index < activeSmartObjectFlames.length; index += 1) {
        const entry = activeSmartObjectFlames[index]!;
        const t = elapsed * 6.5 + entry.phase;
        const height =
          0.88 + Math.sin(t) * 0.1 + Math.sin(t * 2.17) * 0.05;
        const width = 0.92 + Math.cos(t * 1.37) * 0.07;
        entry.flame.scale.set(width, height, width);
      }
    }

    const presentation = resolvePresentation();
    const duskTarget = presentation.duskFactor;
    presentationDusk +=
      (duskTarget - presentationDusk) * (1 - Math.exp(-dt * 5));
    const targetDusk = presentationDusk > 0.42;
    const liveSeason = presentation.season;

    meshLayer.setSeason(liveSeason);
    atmosphere.update(dt, elapsed, targetDusk, liveSeason);
    meshLayer.update(dt, elapsed, targetDusk, distance);
    fabricLayer.update(dt, elapsed, presentationDusk, atmosphere.wind);
    cliffsideFeatures.update(dt, elapsed, presentationDusk);
    coastBackdrop.update(dt, elapsed, presentationDusk, liveSeason, camera);

    const worldTerrain = runtime.getWorldState().terrain;
    const gridSize = worldTerrain.length || 24;
    if (
      cachedMacroTerrainVersion !== worldVersion ||
      cachedBuildableMask.length !== gridSize * gridSize
    ) {
      if (cachedBuildableMask.length !== gridSize * gridSize) {
        cachedBuildableMask = new Uint8Array(gridSize * gridSize);
        cachedHeightMap = new Float32Array(gridSize * gridSize);
      }
      for (let z = 0; z < gridSize; z += 1) {
        const row = worldTerrain[z];
        for (let x = 0; x < gridSize; x += 1) {
          const cell = row?.[x];
          const kind = cell?.kind;
          const idx = z * gridSize + x;
          cachedBuildableMask[idx] =
            kind === "water" ? 0 : kind === "cliff" ? 2 : 1;
          cachedHeightMap[idx] = cell?.elevation ?? 0;
        }
      }
      cachedMacroTerrainVersion = worldVersion;
    }

    const workSites = latestObservation.workSites;
    if (cachedMacroSites.length !== workSites.length) {
      cachedMacroSites.length = workSites.length;
    }
    for (let i = 0; i < workSites.length; i += 1) {
      const s = workSites[i]!;
      const existing = cachedMacroSites[i];
      if (existing) {
        existing.id = s.id;
        existing.kind = s.kind;
        existing.x = s.cell.x;
        existing.z = s.cell.z;
      } else {
        cachedMacroSites[i] = { id: s.id, kind: s.kind, x: s.cell.x, z: s.cell.z };
      }
    }

    const obsResidents = latestObservation.residents;
    if (cachedMacroResidents.length !== obsResidents.length) {
      cachedMacroResidents.length = obsResidents.length;
    }
    for (let i = 0; i < obsResidents.length; i += 1) {
      const r = obsResidents[i]!;
      const existing = cachedMacroResidents[i];
      if (existing) {
        existing.x = r.x;
        existing.z = r.z;
      } else {
        cachedMacroResidents[i] = { x: r.x, z: r.z };
      }
    }

    macroEvents.update({
      dt,
      elapsedSeconds: latestObservation.timeSeconds,
      tick: Math.round(latestObservation.timeSeconds * 50),
      seed: latestObservation.seed,
      sites: cachedMacroSites,
      residents: cachedMacroResidents,
      buildableMask: cachedBuildableMask,
      heightMap: cachedHeightMap,
    });

    const macroActions = macroEvents.drainWorldActions();
    if (macroActions.length > 0) {
      for (const action of macroActions) {
        if (action.kind === "clear") {
          const tx = Math.round(action.x);
          const tz = Math.round(action.z);
          if (runtime.demolishAt(tx, tz) || runtime.demolishStructureAt(tx, tz)) {
            afterPlaceEdit({ x: tx, z: tz });
          }
        } else if (action.kind === "relocate") {
          const fx = Math.round(action.fromX);
          const fz = Math.round(action.fromZ);
          const tx = Math.round(action.toX);
          const tz = Math.round(action.toZ);
          const placed =
            action.buildingKind === "garden"
              ? runtime.placeStructure("garden", { x: tx, z: tz })
              : action.buildingKind === "workshop" || action.buildingKind === "store"
                ? runtime.placeStructure("store", { x: tx, z: tz })
                : runtime.placeStructure("cottage", { x: tx, z: tz });
          if (placed) {
            runtime.demolishAt(fx, fz) || runtime.demolishStructureAt(fx, fz);
            afterPlaceEdit({ x: tx, z: tz });
          }
        } else if (action.kind === "sprout") {
          const tx = Math.round(action.x);
          const tz = Math.round(action.z);
          const placed =
            action.buildingKind === "garden"
              ? runtime.placeStructure("garden", { x: tx, z: tz })
              : action.buildingKind === "workshop" || action.buildingKind === "store"
                ? runtime.placeStructure("store", { x: tx, z: tz })
                : action.buildingKind === "cottage"
                  ? runtime.placeStructure("cottage", { x: tx, z: tz })
                  : false;
          if (placed) {
            afterPlaceEdit({ x: tx, z: tz });
          }
        }
      }
    }

    const tradeBeat = observeRuntimeWorldBeats(
      runtime.getSimulationDisplaySeconds?.() ?? 0
    );
    const tradeTarget = tradeBeat.tradeBoat.phase === "docked" ? 1 : 0;
    tradeBoatProgress +=
      (tradeTarget - tradeBoatProgress) * (1 - Math.exp(-dt * 1.4));
    tradeBoatGroup.position.lerpVectors(
      tradeBoatAwayPos,
      tradeBoatDockedPos,
      tradeBoatProgress
    );
    tradeBoatGroup.position.y = -0.06 + Math.sin(elapsed * 1.6) * 0.05;
    tradeBoatGroup.rotation.z = Math.sin(elapsed * 1.15 + 0.7) * 0.04;
    tradeBoatLanternMat.emissiveIntensity = 0.55 + presentationDusk * 1.15;

    sampleVillageMood(presentationDusk, presentation.seasonWeights, villageMood);
    const background = scene.background as THREE.Color;
    background.set(villageMood.bg);
    washUniforms.uDusk.value = presentationDusk;
    washUniforms.uGold.value = villageMood.gold;
    washUniforms.uTime.value = elapsed;
    washUniforms.uPaperColor.value.copy(background);
    sunLight.color.set(villageMood.sun);
    sunLight.intensity = villageMood.sunIntensity;
    hemiLight.color.set(villageMood.hemiSky);
    hemiLight.groundColor.set(villageMood.hemiGround);
    hemiLight.intensity = villageMood.hemiIntensity;
    if (scene.fog) {
      const fog = scene.fog as THREE.Fog;
      const fogScale = Math.max(1, distance / 26);
      fog.color.copy(background);
      fog.near = DAY_FOG_NEAR * fogScale * presentation.fogNearScale;
      fog.far = DAY_FOG_FAR * fogScale * presentation.fogFarScale;
    }

    updateGhost();

    if (
      latestObservation.graph.bridgeOpen !== lastBridgeOpen ||
      latestObservation.deliveries !== lastDeliveryCount
    ) {
      lastBridgeOpen = latestObservation.graph.bridgeOpen;
      lastDeliveryCount = latestObservation.deliveries;
      statusDirty = true;
    }
    if (statusDirty || elapsed - lastStatusAt >= STATUS_CADENCE_SECONDS) {
      emitStatus();
    }
    perf.end("update");

    if (renderer.shadowMap.enabled && simSpeed > 0) {
      shadowUpdateTimer += dt;
      if (shadowUpdateTimer >= 0.1) {
        shadowUpdateTimer = 0;
        renderer.shadowMap.needsUpdate = true;
      }
    }
    composer.render(presentationDusk, elapsed, "full", perfPhases);
    perf.recordRenderer(renderer.info);
  };

  await yieldToMain();
  applyCamera();
  emitStatus();
  composer.render(presentationDusk, 0, "full", perfPhases);
  rafId = requestAnimationFrame(tick);

  let devInspect:
    | ((options?: VillageSceneInspectOptions) => VillageSceneInspection)
    | null = null;
  let devResetPerfPeaks: (() => void) | null = null;
  const api: VillageSceneApi = {
    setSimSpeed(speed: VillageSimSpeed): void {
      if (!isVillageSimSpeed(speed) || simSpeed === speed) return;
      simSpeed = speed;
      statusDirty = true;
      emitStatus();
    },
    setTool(nextTool: VillageTool): void {
      if (tool === nextTool) return;
      tool = nextTool;
      hoverCacheKey = "\u0000";
      if (hoverCell) updateHover(hoverCell);
      statusDirty = true;
      emitStatus();
    },
    setHudHidden(hidden: boolean): void {
      if (hudHidden === hidden) return;
      hudHidden = hidden;
      statusDirty = true;
      emitStatus();
    },
    setTimeOfDay(nextTimeOfDay: VillageTimeOfDay): void {
      if (timeOfDay === nextTimeOfDay) return;
      timeOfDay = nextTimeOfDay;
      statusDirty = true;
      emitStatus();
    },
    setAutoAdvanceSeasons(enabled: boolean): void {
      if (autoAdvanceSeasons === enabled) return;
      autoAdvanceSeasons = enabled;
      statusDirty = true;
      emitStatus();
    },
    focusOverview(): void {
      applyCameraFocusOverview(false);
    },
    undo(): void {
      if (!runtime.undo()) return;
      syncScenery();
      lastWorldVersion = runtime.getWorldState().version;
      refreshSimulation();
      syncLandscapeLayers();
      syncOpportunityMarkers(latestObservation);
      syncSmartObjects(latestObservation);
      syncResidents(latestObservation, 0, false);
      statusDirty = true;
      emitStatus();
    },
    redo(): void {
      if (!runtime.redo()) return;
      syncScenery();
      lastWorldVersion = runtime.getWorldState().version;
      refreshSimulation();
      syncLandscapeLayers();
      syncOpportunityMarkers(latestObservation);
      syncSmartObjects(latestObservation);
      syncResidents(latestObservation, 0, false);
      statusDirty = true;
      emitStatus();
    },
    damageBridge(cell: VillageCell): boolean {
      const changed = runtime.damageBridgeAt(cell.x, cell.z);
      if (!changed) return false;
      afterPlaceEdit(cell);
      return true;
    },
    demolishBridge(cell: VillageCell): boolean {
      const changed = runtime.demolishBridgeAt(cell.x, cell.z);
      if (!changed) return false;
      afterPlaceEdit(cell);
      return true;
    },
    paintTerrain(cell: VillageCell, kind: VillagePaintKind): boolean {
      if (!runtime.paintTerrainAt(cell.x, cell.z, kind)) return false;
      afterPlaceEdit(cell);
      return true;
    },
    inspect(
      inspectOptions: VillageSceneInspectOptions = {}
    ): VillageSceneInspection {
      const observation = latestObservation;
      const cameraEvidence = collectCameraEvidence();
      const visibility: LiveSceneVisibilityInspection =
        inspectOptions.visibility === true
          ? collectVisibility(cameraEvidence)
          : { camera: cameraEvidence, subjects: [] };
      const state = runtime.getWorldState();
      const environment = runtime.getEnvironment();
      const heights: Record<string, number> = {};
      for (const [key, value] of state.heights) heights[key] = value;
      const core = observation.core as
        | { readonly projects?: readonly unknown[] }
        | null
        | undefined;
      const rawProjects =
        core && Array.isArray(core.projects) ? core.projects : EMPTY_PROJECTS;
      const channels = collectVillageChannelPlacements(environment, state);
      const channelWorks = collectVillageChannelWorks(
        environment,
        observation.opportunities,
        rawProjects
      );
      const wateringResidentIds = observation.residents
        .filter((resident) => resident.watering === true)
        .map((resident) => resident.id);
      const info = renderer.info;
      return {
        mode: "village",
        live: true,
        seed: observation.seed,
        preset: state.preset ?? DEFAULT_VILLAGE_LAYOUT_ID,
        shortageArchetype: state.shortageArchetype ?? null,
        shortageLabel: state.shortageLabel ?? null,
        layout: runtime.getLayout(),
        simTime: observation.timeSeconds,
        simSpeed,
        tool,
        hudHidden,
        ecosystem: ecosystemEnabled,
        landscape: landscapeEnabled,
        emergent: emergentEnabled,
        bridgeOpen: observation.graph.bridgeOpen,
        bridgeCell: bridgeCellFromObservation(observation),
        graph: observation.graph,
        bridges: observation.graph.bridges,
        observation: {
          timeSeconds: observation.timeSeconds,
          deliveries: observation.deliveries,
          cargo: observation.cargo,
          production: observation.production,
          workSites: observation.workSites,
          opportunities: observation.opportunities,
          landHistory: observation.landHistory,
          residents: observation.residents,
          graph: observation.graph,
          core: observation.core,
        },
        residents: observation.residents,
        workSites: observation.workSites,
        opportunities: observation.opportunities,
        workLabel: computeWorkLabel(observation),
        production: observation.production,
        deliveries: observation.deliveries,
        place: {
          v: 1,
          seed: state.seed,
          preset: state.preset ?? DEFAULT_VILLAGE_LAYOUT_ID,
          heights,
          trees: [...state.trees],
          bridges: observation.graph.bridges,
          placements: state.placements ?? [],
          revision: state.revision ?? 0,
          appliedCompletionIds: [...(state.appliedCompletionIds ?? [])],
          suppressedCrossingIds: [...(state.suppressedCrossingIds ?? [])],
          suppressedStructureIds: [...(state.suppressedStructureIds ?? [])],
        },
        renderedResidents: buildRenderedResidents(),
        camera: cameraEvidence,
        visibility,
        renderer: {
          drawCalls: info.render.calls,
          triangles: info.render.triangles,
          geometries: info.memory.geometries,
          textures: info.memory.textures,
          programs: info.programs?.length ?? 0,
        },
        landHistory: observation.landHistory,
        channels,
        channelWorks,
        wateringResidentIds,
        canvas: { width: viewportWidth, height: viewportHeight },
        core: observation.core,
        perf: perf.snapshot(),
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      const inspectWindow = window as Window & {
        __villageInspect?: (
          options?: VillageSceneInspectOptions
        ) => VillageSceneInspection;
        __villagePerfResetPeaks?: () => void;
      };
      if (devInspect && inspectWindow.__villageInspect === devInspect) {
        delete inspectWindow.__villageInspect;
      }
      if (
        devResetPerfPeaks &&
        inspectWindow.__villagePerfResetPeaks === devResetPerfPeaks
      ) {
        delete inspectWindow.__villagePerfResetPeaks;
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
      for (const record of rigs.values()) disposeRigRecord(record);
      rigs.clear();
      for (const record of opportunityMarkers.values()) {
        disposeMarkerRecordGeometry(record);
      }
      opportunityMarkers.clear();
      opportunityRoot.removeFromParent();
      opportunityDeckGeo.dispose();
      opportunityPostGeo.dispose();
      projectStakeGeo.dispose();
      projectStoneGeo.dispose();
      projectSupportGeo.dispose();
      projectProgressGeo.dispose();
      projectClothGeo.dispose();
      opportunityDeckMat.dispose();
      opportunityPostMat.dispose();
      projectStakeMat.dispose();
      projectSupportMat.dispose();
      projectClaimMat.dispose();
      projectProgressMat.dispose();
      projectClothMat.dispose();
      disposeWallGeometry();
      disposeSettlementGeometry();
      wallRoot.removeFromParent();
      smartObjectRoot.removeFromParent();
      smartObjectRecords.clear();
      activeSmartObjectFlames.length = 0;
      hearthStoneGeo.dispose();
      hearthLogGeo.dispose();
      hearthFlameGeo.dispose();
      hearthEmberGeo.dispose();
      grovePatchGeo.dispose();
      groveShrubGeo.dispose();
      groveBerryGeo.dispose();
      hearthFlameMat.dispose();
      hearthEmberMat.dispose();
      grovePatchMat.dispose();
      groveBerryMat.dispose();
      wallKit?.dispose();
      landHistoryRoot.removeFromParent();
      macroEvents.dispose();
      if (typeof window !== "undefined") {
        const w = window as typeof window & { __villageMacroSummary?: typeof getMacroSummary };
        if (w.__villageMacroSummary === getMacroSummary) {
          delete w.__villageMacroSummary;
        }
      }
      trailGeometry.dispose();
      trailMaterial.dispose();
      irrigationRoot.removeFromParent();
      earthStrip.geometry.dispose();
      earthMaterial.dispose();
      waterStrip.geometry.dispose();
      waterMaterial.dispose();
      fallowRoot.removeFromParent();
      fallowPatchMesh.dispose();
      fallowTuftMesh.dispose();
      fallowPatchGeo.dispose();
      fallowPatchMat.dispose();
      fallowTuftGeo.dispose();
      fallowTuftMat.dispose();
      pailGeo.dispose();
      pailMat.dispose();
      ghostGeo.dispose();
      ghostSolidMat.dispose();
      ghostEdgesMat.dispose();
      meshLayer.dispose();
      fabricLayer.dispose();
      atmosphere.dispose();
      coastBackdrop.dispose();
      cliffsideFeatures.dispose();
      tradeBoatGroup.removeFromParent();
      tradeBoatHullGeo.dispose();
      tradeBoatHullMat.dispose();
      tradeBoatMastGeo.dispose();
      tradeBoatMastMat.dispose();
      tradeBoatSailGeo.dispose();
      tradeBoatSailMat.dispose();
      tradeBoatLanternGeo.dispose();
      tradeBoatLanternMat.dispose();
      runtime.dispose();
      composer.dispose();
      disposeWashResources();
      renderer.dispose();
    },
  };

  if (process.env.NODE_ENV !== "production") {
    devInspect = (inspectOptions?: VillageSceneInspectOptions) =>
      api.inspect(inspectOptions);
    devResetPerfPeaks = () => perf.resetRendererPeak();
    const inspectWindow = window as Window & {
      __villageInspect?: (
        options?: VillageSceneInspectOptions
      ) => VillageSceneInspection;
      __villagePerfResetPeaks?: () => void;
    };
    inspectWindow.__villageInspect = devInspect;
    inspectWindow.__villagePerfResetPeaks = devResetPerfPeaks;
  }

  return api;
}
