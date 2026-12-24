/**
 * Close-up Hero Studio inspection workbench for authored hero assets.
 *
 * Plain Three.js controller: owns a crisp antialiased renderer, three-point
 * storybook lighting, damped orbit/zoom around the active asset, the shared
 * watercolor post-processing composer, and full disposal on unmount.
 */

import * as THREE from "three";

import { createHeroCottage } from "../heroCottage";
import { createFigurineCritter } from "../critters/figurineCritter";
import type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
} from "../critters/heroCritter";
import { createWatercolorComposer } from "../postprocess";
import {
  createVillageMoodSample,
  sampleVillageMood,
} from "../mood";
import { disposeWashResources, washUniforms } from "../paint";
import { createSeasonBlend } from "../seasonVisuals";
import type { BuildingLifecycleState } from "../stateParts";
import {
  createCritterWorkshopControls,
  isCritterGesture,
  normalizeCritterWorkshopControls,
  type CritterGesture,
  type CritterWorkshopControls,
} from "../critters/critterWorkshop";
import {
  parseStudioCrateParams,
  parseStudioParams,
  parseStudioWorkshopParams,
  type StudioProceduralQueryParams,
  type StudioWorkshopQueryParams,
} from "./studioParams";
import {
  CRATE_EXERCISE_DURATION,
  createCrateExerciseStatus,
  type CrateExerciseOptions,
  type CrateExerciseStatus,
} from "./studioCrateExercise";
import { createStudioCritterStage } from "./studioCritterStage";
import {
  resolveStudioAssetId,
  STUDIO_BUILDING_DEFINITIONS,
  type HeroBuildingBuilderId,
  type StudioAssetId,
  type StudioBuildingDefinition,
} from "./studioAssets";
import {
  createStudioProceduralBuilding,
  type StudioProceduralBuildingInstance,
} from "./studioProceduralBuilding";

export {
  DEFAULT_STUDIO_ASSET_ID,
  resolveStudioAssetId,
  STUDIO_ASSET_IDS,
} from "./studioAssets";
export type { StudioAssetId } from "./studioAssets";

export interface StudioAssetInstance {
  group: THREE.Group;
  update(elapsed: number, dt: number, duskFactor: number): void;
  setAnim?(anim: CritterAnimState): void;
  setProp?(prop: CritterPropKind): void;
  setAccessory?(accessory: CritterAccessoryKind): void;
  setWorkshop?(controls: Partial<CritterWorkshopControls>): void;
  getWorkshop?(): Readonly<CritterWorkshopControls>;
  setGesture?(gesture: CritterGesture, progress?: number): void;
  getGesture?(): CritterGesture;
  setCrateExercise?(options: CrateExerciseOptions | boolean): void;
  getCrateExerciseState?(): CrateExerciseStatus;
  setCrateExerciseListener?(
    listener: ((status: CrateExerciseStatus) => void) | null
  ): void;
  dispose(): void;
}

export interface StudioAssetDefinition {
  label: string;
  kind: "building" | "critter";
  cameraPos: [number, number, number];
  target: [number, number, number];
  /** Shows Studio seed/palette controls and remounts on variation changes. */
  variation?: boolean;
  /** Shows the housing tier selector (cottage tiers). */
  housingTiers?: boolean;
  /** Shows the trade tier selector (bakery ladder). */
  tradeTiers?: boolean;
  create: (
    seed: number,
    state: BuildingLifecycleState,
    procedural?: StudioProceduralQueryParams
  ) => StudioAssetInstance;
}

function createCritterStage(
  glbUrl: string,
  initialAnim: CritterAnimState,
  initialProp: CritterPropKind
): StudioAssetInstance {
  const critter = createFigurineCritter(glbUrl, {
    includeBase: false,
    initialAnim,
    initialProp,
    useSkeletalClips: true,
  });
  return createStudioCritterStage(critter, { initialAnim, initialProp });
}

const HERO_COTTAGE_STUDIO = STUDIO_BUILDING_DEFINITIONS.cottage;

/**
 * Full-detail Studio/hero builders keyed by Studio metadata. Hero Studio
 * renders these; the live village selects the live builder table in
 * `buildings.ts`. Both the live and Studio cottage/inn paths share
 * `halfTimberHouse.ts`, so `createHeroCottage` only adds Studio framing and
 * the vignette base.
 */
const STUDIO_BUILDING_BUILDERS: Record<
  HeroBuildingBuilderId,
  (
    seed: number,
    state: BuildingLifecycleState,
    studio: StudioBuildingDefinition,
    procedural: StudioProceduralQueryParams
  ) => StudioAssetInstance
> = {
  createHeroCottage: (seed, state, studio, procedural) => {
    // Live and Studio share halfTimberHouse; Studio wires its variation and
    // housing-tier controls through the wrapper options.
    const roofVariant =
      procedural.palette % 3 === 0
        ? "terracotta"
        : procedural.palette % 3 === 1
          ? "slate"
          : "thatch";
    const cottage = createHeroCottage(procedural.seed ?? seed, {
      includeBase: studio.includeBase,
      state,
      scope: "studio",
      housingTier: procedural.tier,
      roofVariant,
    });
    return {
      group: cottage.group,
      update: (elapsed, _dt, duskFactor) =>
        cottage.update(elapsed, duskFactor),
      dispose: () => cottage.dispose(),
    };
  },
  createStudioProceduralBuilding: (seed, state, studio, procedural) => {
    const kind = studio.proceduralKind;
    if (!kind) {
      throw new Error(
        "createStudioProceduralBuilding requires studio.proceduralKind"
      );
    }
    let instance: StudioProceduralBuildingInstance | null =
      createStudioProceduralBuilding(kind, {
        seed: procedural.seed,
        paletteIndex: procedural.palette,
        housingTier: procedural.tier,
        tradeTier: procedural.tradeTier,
        state,
      });
    return {
      group: instance.group,
      update: (elapsed, dt, duskFactor) =>
        instance?.update(elapsed, dt, duskFactor),
      dispose: () => {
        instance?.dispose();
        instance = null;
      },
    };
  },
};

function createStudioBuildingAsset(
  definition: StudioBuildingDefinition
): StudioAssetDefinition {
  const builder = STUDIO_BUILDING_BUILDERS[definition.studioBuilder];
  return {
    label: definition.label,
    kind: "building",
    cameraPos: [...definition.cameraPos],
    target: [...definition.target],
    variation: definition.variation === true,
    housingTiers: definition.housingTiers === true,
    tradeTiers: definition.tradeTiers === true,
    create: (seed, state, procedural) => {
      const defaultTier =
        definition.assetId === "cottage" ? ("lodge" as const) : ("cottage" as const);
      const proceduralParams = procedural ?? {
        seed,
        palette: 0,
        tier: defaultTier,
        tradeTier: 2 as const,
      };
      return builder(seed, state, definition, proceduralParams);
    },
  };
}

export const STUDIO_ASSETS: Record<StudioAssetId, StudioAssetDefinition> = {
  cottage: createStudioBuildingAsset(HERO_COTTAGE_STUDIO),
  workshop: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.workshop),
  boathouse: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.boathouse),
  mill: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.mill),
  smokehouse: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.smokehouse),
  kiln: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.kiln),
  bakery: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.bakery),
  tower: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.tower),
  gatehouse: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.gatehouse),
  greenhouse: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.greenhouse),
  observatory: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.observatory),
  townHall: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.townHall),
  weaver: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.weaver),
  well: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.well),
  inn: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.inn),
  chapel: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.chapel),
  windmill: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.windmill),
  lighthouse: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.lighthouse),
  market: createStudioBuildingAsset(STUDIO_BUILDING_DEFINITIONS.market),
  rabbit: {
    label: "Hero Rabbit",
    kind: "critter",
    cameraPos: [1.35, 0.92, 1.55],
    target: [0, 0.34, 0],
    create: () => createCritterStage("/models/village/hero/rabbit-mixamo.glb", "walk", "basket"),
  },
  badger: {
    label: "Hero Badger",
    kind: "critter",
    cameraPos: [1.35, 0.92, 1.55],
    target: [0, 0.34, 0],
    create: () => createCritterStage("/models/village/hero/badger-mixamo.glb", "idle", "lantern"),
  },
  fox: {
    label: "Hero Fox",
    kind: "critter",
    cameraPos: [1.35, 0.92, 1.55],
    target: [0, 0.34, 0],
    create: () => createCritterStage("/models/village/hero/fox-mixamo.glb", "walk", "none"),
  },
  mouse: {
    label: "Hero Mouse",
    kind: "critter",
    cameraPos: [1.35, 0.92, 1.55],
    target: [0, 0.34, 0],
    create: () => createCritterStage("/models/village/hero/mouse-mixamo.glb", "chat", "basket"),
  },
  otter: {
    label: "Hero Otter",
    kind: "critter",
    cameraPos: [1.35, 0.92, 1.55],
    target: [0, 0.34, 0],
    create: () => createCritterStage("/models/village/hero/otter-mixamo.glb", "celebrate", "lantern"),
  },
};

export const STUDIO_ASSET_LIST: Array<{
  id: StudioAssetId;
  label: string;
  kind: StudioAssetDefinition["kind"];
  variation: boolean;
  housingTiers: boolean;
  tradeTiers: boolean;
}> = (Object.keys(STUDIO_ASSETS) as StudioAssetId[]).map((id) => ({
  id,
  label: STUDIO_ASSETS[id].label,
  kind: STUDIO_ASSETS[id].kind,
  variation: STUDIO_ASSETS[id].variation === true,
  housingTiers: STUDIO_ASSETS[id].housingTiers === true,
  tradeTiers: STUDIO_ASSETS[id].tradeTiers === true,
}));

export interface HeroStudioApi {
  setAsset(id: StudioAssetId): void;
  setState(state: BuildingLifecycleState): void;
  setProcedural(procedural: Partial<StudioProceduralQueryParams>): void;
  getProcedural(): Readonly<StudioProceduralQueryParams>;
  setAnim(anim: CritterAnimState): void;
  setProp(prop: CritterPropKind): void;
  setAccessory(accessory: CritterAccessoryKind): void;
  /** Animation Workshop controls for the active critter. */
  setWorkshop(controls: Partial<CritterWorkshopControls>): void;
  getWorkshop(): Readonly<CritterWorkshopControls>;
  setGesture(gesture: CritterGesture, progress?: number): void;
  getGesture(): CritterGesture;
  /** Dedicated replayable crate exercise (approach -> grip -> carry -> turn -> release -> depart). */
  setCrateExercise(options: CrateExerciseOptions | boolean): void;
  getCrateExerciseState(): CrateExerciseStatus;
  setCrateExerciseListener(
    listener: ((status: CrateExerciseStatus) => void) | null
  ): void;
  setDusk(dusk: boolean): void;
  dispose(): void;
}

const DAY_BG = new THREE.Color("#f4ecdc");
const DAY_SUN = new THREE.Color("#fff5e2");
const DAY_HEMI_SKY = new THREE.Color("#fffcf5");
const DAY_HEMI_GROUND = new THREE.Color("#d8c8a8");
const DAY_RIM = new THREE.Color("#b2c8e0");
const DUSK_RIM = new THREE.Color("#8b93c4");

const ORBIT_SPEED = 0.0055;
const ZOOM_SPEED = 0.0012;
const MIN_RADIUS = 0.9;
const MAX_RADIUS = 8.0;
const MIN_PHI = 0.35;
const MAX_PHI = 1.5;

export function mountHeroStudio(
  container: HTMLElement,
  assetId?: string
): HeroStudioApi {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const canvas = renderer.domElement;
  canvas.style.position = "absolute";
  canvas.style.inset = "0";
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.touchAction = "none";
  canvas.style.outline = "none";
  canvas.style.cursor = "grab";
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.background = DAY_BG.clone();
  const studioMood = createVillageMoodSample();
  const STUDIO_MOOD_SEASON = createSeasonBlend();

  const orbitTarget = new THREE.Vector3();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);

  // Warm directional sun from front-left-high with crisp soft shadows.
  const sunLight = new THREE.DirectionalLight(DAY_SUN.getHex(), 2.1);
  sunLight.position.set(-3.2, 6.2, 4.8);
  washUniforms.uSunDir.value.copy(sunLight.position).normalize();
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  const shadowCam = sunLight.shadow.camera;
  shadowCam.left = -4;
  shadowCam.right = 4;
  shadowCam.top = 4;
  shadowCam.bottom = -4;
  shadowCam.near = 0.5;
  shadowCam.far = 20;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.02;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Sky/ground hemisphere fill.
  const hemiLight = new THREE.HemisphereLight(
    DAY_HEMI_SKY.getHex(),
    DAY_HEMI_GROUND.getHex(),
    1.25
  );
  scene.add(hemiLight);

  // Cool slate rim/fill on the right-back so shadow sides pick up a watercolor blue tint.
  const rimLight = new THREE.DirectionalLight(DAY_RIM.getHex(), 0.55);
  rimLight.position.set(4.2, 3.2, -3.0);
  scene.add(rimLight);
  scene.add(rimLight.target);

  // Disable the radial island rim dissolve in close-up inspection mode.
  if (!washUniforms.uRimStart) {
    washUniforms.uRimStart = { value: 0 };
  }
  if (!washUniforms.uRimEnd) {
    washUniforms.uRimEnd = { value: 0 };
  }
  const previousRimStart = washUniforms.uRimStart.value;
  const previousRimEnd = washUniforms.uRimEnd.value;
  washUniforms.uRimStart.value = 999;
  washUniforms.uRimEnd.value = 1000;

  const composer = createWatercolorComposer(renderer, scene, camera);

  // Camera orbit/zoom state derived from the active asset's framing.
  let radius = 1;
  let theta = 0;
  let phi = 1;
  let targetRadius = radius;
  let targetTheta = theta;
  let targetPhi = phi;

  const applyCamera = (): void => {
    const sinPhi = Math.sin(phi);
    camera.position.set(
      orbitTarget.x + radius * sinPhi * Math.sin(theta),
      orbitTarget.y + radius * Math.cos(phi),
      orbitTarget.z + radius * sinPhi * Math.cos(theta)
    );
    camera.lookAt(orbitTarget);
  };

  let currentAssetId = resolveStudioAssetId(assetId);
  let currentState: BuildingLifecycleState = "complete";
  const initialProcedural =
    typeof window !== "undefined"
      ? parseStudioParams(window.location.search).procedural
      : {
          seed: 42,
          palette: 0,
          tier: "cottage" as const,
          tradeTier: 2 as const,
        };
  let currentProcedural: StudioProceduralQueryParams = {
    ...initialProcedural,
  };
  let currentAnim: CritterAnimState = "idle";
  let currentProp: CritterPropKind = "basket";
  let currentAccessory: CritterAccessoryKind = "none";
  let currentAsset: StudioAssetInstance | null = null;
  const initialWorkshop: StudioWorkshopQueryParams =
    typeof window !== "undefined"
      ? parseStudioWorkshopParams(window.location.search)
      : {
          controls: createCritterWorkshopControls(),
          gesture: "none",
        };
  const currentWorkshop: CritterWorkshopControls =
    createCritterWorkshopControls(initialWorkshop.controls);
  let currentGesture: CritterGesture = initialWorkshop.gesture;
  const initialCrateParams =
    typeof window !== "undefined"
      ? parseStudioCrateParams(window.location.search)
      : { crateExercise: false, crateTime: null };
  let externalCrateListener:
    | ((status: CrateExerciseStatus) => void)
    | null = null;
  let pendingCrateInit: { time: number | null } | null =
    initialCrateParams.crateExercise
      ? { time: initialCrateParams.crateTime }
      : null;
  let savedCrateExercise: {
    active: boolean;
    time: number;
    completed: boolean;
  } | null = null;

  const mountAsset = (
    id: StudioAssetId,
    state: BuildingLifecycleState,
    resetCamera: boolean
  ): void => {
    const definition = STUDIO_ASSETS[id];
    const previousExercise = currentAsset?.getCrateExerciseState?.() ?? null;
    if (currentAsset) {
      scene.remove(currentAsset.group);
      currentAsset.dispose();
      currentAsset = null;
    }
    if (previousExercise?.active) {
      savedCrateExercise = {
        active: true,
        time: previousExercise.completed
          ? CRATE_EXERCISE_DURATION
          : previousExercise.time,
        completed: previousExercise.completed,
      };
    }

    const instance = definition.create(42, state, currentProcedural);
    if (definition.kind === "critter") {
      instance.setAnim?.(currentAnim);
      instance.setProp?.(currentProp);
      instance.setAccessory?.(currentAccessory);
      instance.setWorkshop?.(currentWorkshop);
      instance.setGesture?.(currentGesture);
    }
    scene.add(instance.group);
    currentAsset = instance;

    if (definition.kind === "critter" && instance.setCrateExercise) {
      let initialExercise: CrateExerciseOptions | null = null;
      if (previousExercise?.active) {
        initialExercise = {
          active: true,
          time: previousExercise.completed
            ? CRATE_EXERCISE_DURATION
            : previousExercise.time,
          completed: previousExercise.completed,
        };
      } else if (pendingCrateInit) {
        initialExercise = {
          active: true,
          time: pendingCrateInit.time ?? 0,
        };
        pendingCrateInit = null;
      } else if (savedCrateExercise?.active) {
        initialExercise = {
          active: true,
          time: savedCrateExercise.time,
          completed: savedCrateExercise.completed,
        };
      }
      if (initialExercise) {
        instance.setCrateExercise(initialExercise);
      }
      instance.setCrateExerciseListener?.((exerciseStatus) => {
        savedCrateExercise = exerciseStatus.active
          ? {
              active: true,
              time: exerciseStatus.time,
              completed: exerciseStatus.completed,
            }
          : null;
        externalCrateListener?.(exerciseStatus);
      });
    }

    if (!resetCamera) return;

    orbitTarget.set(...definition.target);
    sunLight.target.position.copy(orbitTarget);
    rimLight.target.position.copy(orbitTarget);

    const offset = new THREE.Vector3(...definition.cameraPos).sub(orbitTarget);
    radius = offset.length();
    theta = Math.atan2(offset.x, offset.z);
    phi = Math.acos(THREE.MathUtils.clamp(offset.y / radius, -1, 1));
    targetRadius = radius;
    targetTheta = theta;
    targetPhi = phi;
    applyCamera();
  };
  mountAsset(currentAssetId, currentState, true);

  // --- Pointer orbit + wheel zoom ------------------------------------------
  let dragging = false;
  let activePointerId: number | null = null;
  let lastPointerX = 0;
  let lastPointerY = 0;

  const handlePointerDown = (event: PointerEvent): void => {
    if (dragging) return;
    if (event.button !== 0 && event.button !== 2) return;
    dragging = true;
    activePointerId = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    canvas.style.cursor = "grabbing";
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture failures from synthetic events.
    }
  };

  const handlePointerMove = (event: PointerEvent): void => {
    if (!dragging || event.pointerId !== activePointerId) return;
    const dx = event.clientX - lastPointerX;
    const dy = event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    targetTheta -= dx * ORBIT_SPEED;
    targetPhi = THREE.MathUtils.clamp(
      targetPhi - dy * ORBIT_SPEED * 0.85,
      MIN_PHI,
      MAX_PHI
    );
  };

  const finishPointer = (event: PointerEvent): void => {
    if (event.pointerId !== activePointerId) return;
    activePointerId = null;
    dragging = false;
    canvas.style.cursor = "grab";
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release failures.
    }
  };

  const handlePointerUp = (event: PointerEvent): void => {
    finishPointer(event);
  };

  const handlePointerCancel = (event: PointerEvent): void => {
    finishPointer(event);
  };

  const handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    targetRadius = THREE.MathUtils.clamp(
      targetRadius * Math.exp(event.deltaY * ZOOM_SPEED),
      MIN_RADIUS,
      MAX_RADIUS
    );
  };

  const handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  canvas.addEventListener("pointerdown", handlePointerDown);
  canvas.addEventListener("pointermove", handlePointerMove);
  canvas.addEventListener("pointerup", handlePointerUp);
  canvas.addEventListener("pointercancel", handlePointerCancel);
  canvas.addEventListener("wheel", handleWheel, { passive: false });
  canvas.addEventListener("contextmenu", handleContextMenu);

  // --- Resize --------------------------------------------------------------
  const resize = (): void => {
    const width = Math.max(
      1,
      Math.floor(container.clientWidth || window.innerWidth)
    );
    const height = Math.max(
      1,
      Math.floor(container.clientHeight || window.innerHeight)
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
  resizeObserver?.observe(container);
  window.addEventListener("resize", resize);
  resize();

  // --- Render loop ---------------------------------------------------------
  let dusk = false;
  let duskFactor = 0;
  let elapsed = 0;
  let lastTime = performance.now();
  let rafId = 0;
  let disposed = false;

  const tick = (now: number): void => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
    lastTime = now;
    elapsed += dt;

    const damp = 1 - Math.exp(-dt * 10);
    theta += (targetTheta - theta) * damp;
    phi += (targetPhi - phi) * damp;
    radius += (targetRadius - radius) * damp;
    applyCamera();

    const duskTarget = dusk ? 1 : 0;
    duskFactor += (duskTarget - duskFactor) * (1 - Math.exp(-dt * 5));

    const background = scene.background as THREE.Color;
    sampleVillageMood(duskFactor, STUDIO_MOOD_SEASON, studioMood);
    background.set(studioMood.bg);
    washUniforms.uDusk.value = duskFactor;
    washUniforms.uGold.value = studioMood.gold;
    washUniforms.uTime.value = elapsed;
    washUniforms.uPaperColor.value.copy(background);

    sunLight.color.set(studioMood.sun);
    sunLight.intensity = THREE.MathUtils.lerp(2.1, 0.78, duskFactor);
    hemiLight.color.set(studioMood.hemiSky);
    hemiLight.groundColor.set(studioMood.hemiGround);
    hemiLight.intensity = THREE.MathUtils.lerp(1.25, 0.55, duskFactor);
    rimLight.color.copy(DAY_RIM).lerp(DUSK_RIM, duskFactor);
    rimLight.intensity = THREE.MathUtils.lerp(0.55, 0.34, duskFactor);

    currentAsset?.update(elapsed, dt, duskFactor);

    composer.render(duskFactor, elapsed);
  };

  composer.render(duskFactor, elapsed);
  rafId = requestAnimationFrame(tick);

  const api: HeroStudioApi = {
    setAsset(nextAssetId: StudioAssetId): void {
      if (disposed) return;
      const resolved = resolveStudioAssetId(nextAssetId);
      if (resolved === currentAssetId) return;
      currentAssetId = resolved;
      mountAsset(resolved, currentState, true);
    },
    setState(nextState: BuildingLifecycleState): void {
      if (disposed) return;
      if (nextState === currentState) return;
      currentState = nextState;
      mountAsset(currentAssetId, currentState, false);
    },
    setProcedural(patch: Partial<StudioProceduralQueryParams>): void {
      if (disposed) return;
      const next: StudioProceduralQueryParams = {
        seed:
          typeof patch.seed === "number" && Number.isFinite(patch.seed)
            ? Math.max(0, Math.floor(patch.seed))
            : currentProcedural.seed,
        palette:
          typeof patch.palette === "number" && Number.isFinite(patch.palette)
            ? Math.max(0, Math.floor(patch.palette))
            : currentProcedural.palette,
        tier: patch.tier ?? currentProcedural.tier,
        tradeTier: patch.tradeTier ?? currentProcedural.tradeTier,
      };
      if (
        next.seed === currentProcedural.seed &&
        next.palette === currentProcedural.palette &&
        next.tier === currentProcedural.tier &&
        next.tradeTier === currentProcedural.tradeTier
      ) {
        return;
      }
      currentProcedural = next;
      if (STUDIO_ASSETS[currentAssetId].variation === true) {
        mountAsset(currentAssetId, currentState, false);
      }
    },
    getProcedural(): Readonly<StudioProceduralQueryParams> {
      return currentProcedural;
    },
    setAnim(nextAnim: CritterAnimState): void {
      if (disposed) return;
      currentAnim = nextAnim;
      currentAsset?.setAnim?.(nextAnim);
    },
    setProp(nextProp: CritterPropKind): void {
      if (disposed) return;
      currentProp = nextProp;
      currentAsset?.setProp?.(nextProp);
    },
    setAccessory(nextAccessory: CritterAccessoryKind): void {
      if (disposed) return;
      currentAccessory = nextAccessory;
      currentAsset?.setAccessory?.(nextAccessory);
    },
    setWorkshop(controls: Partial<CritterWorkshopControls>): void {
      if (disposed) return;
      normalizeCritterWorkshopControls(controls, currentWorkshop);
      currentAsset?.setWorkshop?.(currentWorkshop);
    },
    getWorkshop(): Readonly<CritterWorkshopControls> {
      return currentWorkshop;
    },
    setGesture(gesture: CritterGesture, progress?: number): void {
      if (disposed) return;
      const resolved = isCritterGesture(gesture) ? gesture : "none";
      currentGesture = resolved;
      currentAsset?.setGesture?.(
        resolved,
        typeof progress === "number" && Number.isFinite(progress)
          ? Math.min(1, Math.max(0, progress))
          : undefined
      );
    },
    getGesture(): CritterGesture {
      return currentGesture;
    },
    setCrateExercise(options: CrateExerciseOptions | boolean): void {
      if (disposed) return;
      currentAsset?.setCrateExercise?.(options);
    },
    getCrateExerciseState(): CrateExerciseStatus {
      if (currentAsset?.getCrateExerciseState) {
        return currentAsset.getCrateExerciseState();
      }
      const fallback = createCrateExerciseStatus();
      fallback.playing = currentWorkshop.playing;
      return fallback;
    },
    setCrateExerciseListener(
      listener: ((status: CrateExerciseStatus) => void) | null
    ): void {
      externalCrateListener = listener;
      if (disposed) return;
      if (listener && currentAsset?.getCrateExerciseState) {
        listener(currentAsset.getCrateExerciseState());
      }
    },
    setDusk(nextDusk: boolean): void {
      dusk = nextDusk;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);

      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", handlePointerUp);
      canvas.removeEventListener("pointercancel", handlePointerCancel);
      canvas.removeEventListener("wheel", handleWheel);
      canvas.removeEventListener("contextmenu", handleContextMenu);
      window.removeEventListener("resize", resize);
      resizeObserver?.disconnect();

      if (currentAsset) {
        scene.remove(currentAsset.group);
        currentAsset.dispose();
        currentAsset = null;
      }
      composer.dispose();
      washUniforms.uRimStart.value = previousRimStart;
      washUniforms.uRimEnd.value = previousRimEnd;
      disposeWashResources();
      renderer.dispose();
      canvas.remove();
    },
  };

  if (process.env.NODE_ENV !== "production") {
    const devInspect = () => ({
      assetId: currentAssetId,
      crateExercise: api.getCrateExerciseState(),
    });
    const inspectWindow = window as Window & {
      __villageStudioInspect?: () => {
        assetId: StudioAssetId;
        crateExercise: CrateExerciseStatus;
      };
    };
    inspectWindow.__villageStudioInspect = devInspect;
    const originalDispose = api.dispose;
    api.dispose = () => {
      if (inspectWindow.__villageStudioInspect === devInspect) {
        delete inspectWindow.__villageStudioInspect;
      }
      originalDispose();
    };
  }

  return api;
}
