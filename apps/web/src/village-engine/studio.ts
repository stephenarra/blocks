/**
 * Close-up Hero Studio inspection workbench for authored hero assets.
 *
 * Plain Three.js controller: owns a crisp antialiased renderer, three-point
 * storybook lighting, damped orbit/zoom around the active asset, the shared
 * watercolor post-processing composer, and full disposal on unmount.
 */

import * as THREE from "three";

import { createHeroCottage } from "./heroCottage";
import { createFigurineCritter } from "./figurineCritter";
import type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
} from "./heroCritter";
import { createWatercolorComposer } from "./postprocess";
import { disposeWashResources, washUniforms } from "./paint";
import type { BuildingLifecycleState } from "./stateParts";
import {
  resolveStudioAssetId,
  type StudioAssetId,
} from "./studioAssets";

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
  dispose(): void;
}

export interface StudioAssetDefinition {
  label: string;
  kind: "building" | "critter";
  cameraPos: [number, number, number];
  target: [number, number, number];
  create: (seed: number, state: BuildingLifecycleState) => StudioAssetInstance;
}

export const STUDIO_ASSETS: Record<StudioAssetId, StudioAssetDefinition> = {
  cottage: {
    label: "Hero Cottage",
    kind: "building",
    cameraPos: [3.15, 2.05, 3.55],
    target: [0.05, 0.82, 0],
    create: (seed, state) => {
      const cottage = createHeroCottage(seed, { includeBase: true, state });
      return {
        group: cottage.group,
        update: (elapsed, _dt, duskFactor) =>
          cottage.update(elapsed, duskFactor),
        dispose: () => cottage.dispose(),
      };
    },
  },
  rabbit: {
    label: "Hero Rabbit",
    kind: "critter",
    cameraPos: [1.35, 0.92, 1.55],
    target: [0, 0.34, 0],
    create: () =>
      createFigurineCritter("/models/village/hero/rabbit-mixamo.glb", {
        includeBase: true,
        initialAnim: "walk",
        initialProp: "basket",
        useSkeletalClips: true,
      }),
  },
  badger: {
    label: "Hero Badger",
    kind: "critter",
    cameraPos: [1.35, 0.92, 1.55],
    target: [0, 0.34, 0],
    create: () =>
      createFigurineCritter("/models/village/hero/badger-mixamo.glb", {
        includeBase: true,
        initialAnim: "idle",
        initialProp: "lantern",
        useSkeletalClips: true,
      }),
  },
  fox: {
    label: "Hero Fox",
    kind: "critter",
    cameraPos: [1.35, 0.92, 1.55],
    target: [0, 0.34, 0],
    create: () =>
      createFigurineCritter("/models/village/hero/fox-mixamo.glb", {
        includeBase: true,
        initialAnim: "walk",
        initialProp: "none",
        useSkeletalClips: true,
      }),
  },
  mouse: {
    label: "Hero Mouse",
    kind: "critter",
    cameraPos: [1.35, 0.92, 1.55],
    target: [0, 0.34, 0],
    create: () =>
      createFigurineCritter("/models/village/hero/mouse-mixamo.glb", {
        includeBase: true,
        initialAnim: "chat",
        initialProp: "basket",
        useSkeletalClips: true,
      }),
  },
  otter: {
    label: "Hero Otter",
    kind: "critter",
    cameraPos: [1.35, 0.92, 1.55],
    target: [0, 0.34, 0],
    create: () =>
      createFigurineCritter("/models/village/hero/otter-mixamo.glb", {
        includeBase: true,
        initialAnim: "celebrate",
        initialProp: "lantern",
        useSkeletalClips: true,
      }),
  },
};

export const STUDIO_ASSET_LIST: Array<{
  id: StudioAssetId;
  label: string;
  kind: StudioAssetDefinition["kind"];
}> = (Object.keys(STUDIO_ASSETS) as StudioAssetId[]).map((id) => ({
  id,
  label: STUDIO_ASSETS[id].label,
  kind: STUDIO_ASSETS[id].kind,
}));

export interface HeroStudioApi {
  setAsset(id: StudioAssetId): void;
  setState(state: BuildingLifecycleState): void;
  setAnim(anim: CritterAnimState): void;
  setProp(prop: CritterPropKind): void;
  setAccessory(accessory: CritterAccessoryKind): void;
  setDusk(dusk: boolean): void;
  dispose(): void;
}

const DAY_BG = new THREE.Color("#f4ecdc");
const DUSK_BG = new THREE.Color("#2c2732");
const DAY_SUN = new THREE.Color("#fff5e2");
const DUSK_SUN = new THREE.Color("#b7b6e6");
const DAY_HEMI_SKY = new THREE.Color("#fffcf5");
const DUSK_HEMI_SKY = new THREE.Color("#7d84b5");
const DAY_HEMI_GROUND = new THREE.Color("#d8c8a8");
const DUSK_HEMI_GROUND = new THREE.Color("#3b3d57");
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
  let currentAnim: CritterAnimState = "idle";
  let currentProp: CritterPropKind = "basket";
  let currentAccessory: CritterAccessoryKind = "none";
  let currentAsset: StudioAssetInstance | null = null;

  const mountAsset = (
    id: StudioAssetId,
    state: BuildingLifecycleState,
    resetCamera: boolean
  ): void => {
    const definition = STUDIO_ASSETS[id];
    if (currentAsset) {
      scene.remove(currentAsset.group);
      currentAsset.dispose();
      currentAsset = null;
    }

    const instance = definition.create(42, state);
    if (definition.kind === "critter") {
      instance.setAnim?.(currentAnim);
      instance.setProp?.(currentProp);
      instance.setAccessory?.(currentAccessory);
    }
    scene.add(instance.group);
    currentAsset = instance;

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
    background.copy(DAY_BG).lerp(DUSK_BG, duskFactor);
    washUniforms.uDusk.value = duskFactor;
    washUniforms.uTime.value = elapsed;
    washUniforms.uPaperColor.value.copy(background);

    sunLight.color.copy(DAY_SUN).lerp(DUSK_SUN, duskFactor);
    sunLight.intensity = THREE.MathUtils.lerp(2.1, 0.78, duskFactor);
    hemiLight.color.copy(DAY_HEMI_SKY).lerp(DUSK_HEMI_SKY, duskFactor);
    hemiLight.groundColor
      .copy(DAY_HEMI_GROUND)
      .lerp(DUSK_HEMI_GROUND, duskFactor);
    hemiLight.intensity = THREE.MathUtils.lerp(1.25, 0.55, duskFactor);
    rimLight.color.copy(DAY_RIM).lerp(DUSK_RIM, duskFactor);
    rimLight.intensity = THREE.MathUtils.lerp(0.55, 0.34, duskFactor);

    currentAsset?.update(elapsed, dt, duskFactor);

    composer.render(duskFactor, elapsed);
  };

  composer.render(duskFactor, elapsed);
  rafId = requestAnimationFrame(tick);

  return {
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
}
