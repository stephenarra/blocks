/**
 * Living Figurine & Rigged GLB Critter — renders TRELLIS.2 / UniRig / Mixamo
 * GLBs with:
 *   1. Matte watercolor material normalization (metalness: 0, roughness: 0.96).
 *   2. Automatic `THREE.AnimationMixer` playback + smooth cross-fading whenever
 *      the GLB contains matching animation clips (`idle`, `walk`, `carry`,
 *      `chat`, `celebrate`), with graceful fallback to whole-body figurine
 *      motion (hop, squash-and-stretch, sway) when clips are absent.
 *   3. Hand-bone prop sockets (`GripRight`, `RightHand`, `mixamorigRightHand`,
 *      etc.) that mount carried props (`basket`, `lantern`, `timber`) so
 *      critters can genuinely carry and interact with items.
 */

import * as THREE from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import {
  createCritterMicroState,
  evaluateCritterMicro,
} from "./critterMicro";
import type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
  HeroCritterInstance,
} from "./heroCritter";
import { createPaintedCritterMaterial } from "./paint";
import { PAINTED_PALETTE } from "./palette";

export interface FigurineCritterOptions {
  targetHeight?: number;
  includeBase?: boolean;
  initialAnim?: CritterAnimState;
  initialProp?: CritterPropKind;
  /** Play embedded skeletal clips via AnimationMixer when present (default: true). */
  useSkeletalClips?: boolean;
}

interface MicroBoneState {
  bone: THREE.Object3D;
  rest: THREE.Quaternion;
  last: THREE.Quaternion;
}

const DAY_TINT = new THREE.Color("#ffffff");
const DUSK_TINT = new THREE.Color("#b4bdd9");

const CLIP_MATCHERS: Record<CritterAnimState, RegExp> = {
  idle: /idle|rest|breath|stand/i,
  walk: /walk|run|jog|stride/i,
  carry: /carry|hold|work|lift/i,
  chat: /chat|talk|speak|converse/i,
  celebrate: /celebrat|wave|cheer|jump|happy/i,
};

const RIGHT_HAND_SOCKET_NAMES = [
  "GripRight",
  "RightHand",
  "mixamorig:RightHand",
  "mixamorigRightHand",
  "Hand_R",
  "hand.R",
];

const LEFT_HAND_SOCKET_NAMES = [
  "GripLeft",
  "LeftHand",
  "mixamorig:LeftHand",
  "mixamorigLeftHand",
  "Hand_L",
  "hand.L",
];

const HEAD_BONE_NAMES = ["mixamorig:Head", "mixamorigHead", "Head"];
const CHEST_BONE_NAMES = [
  "mixamorig:Spine2",
  "mixamorigSpine2",
  "mixamorig:Spine1",
  "mixamorigSpine1",
  "Chest",
  "Spine",
];

function findFirstBone(
  root: THREE.Object3D,
  names: readonly string[]
): THREE.Object3D | null {
  for (const name of names) {
    const found = root.getObjectByName(name);
    if (found) return found;
  }
  return null;
}

function buildAccessory(
  kind: Exclude<CritterAccessoryKind, "none">,
  ownedGeos: THREE.BufferGeometry[],
  ownedMats: THREE.Material[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = `Accessory_${kind}`;

  if (kind === "sunhat") {
    const strawMat = new THREE.MeshStandardMaterial({
      color: "#d9c28c",
      roughness: 0.95,
      metalness: 0,
    });
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: "#b86b5e",
      roughness: 0.92,
      metalness: 0,
    });
    const brimGeo = new THREE.CylinderGeometry(0.145, 0.155, 0.012, 24);
    const brim = new THREE.Mesh(brimGeo, strawMat);
    brim.castShadow = true;
    g.add(brim);

    const crownGeo = new THREE.CylinderGeometry(0.075, 0.09, 0.055, 20);
    const crown = new THREE.Mesh(crownGeo, strawMat);
    crown.position.y = 0.03;
    crown.castShadow = true;
    g.add(crown);

    const ribbonGeo = new THREE.CylinderGeometry(0.088, 0.092, 0.014, 20);
    const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbon.position.y = 0.012;
    g.add(ribbon);

    ownedGeos.push(brimGeo, crownGeo, ribbonGeo);
    ownedMats.push(strawMat, ribbonMat);
  } else if (kind === "spectacles") {
    const brassMat = new THREE.MeshStandardMaterial({
      color: "#8f6f3e",
      roughness: 0.55,
      metalness: 0.35,
    });
    const ringGeo = new THREE.TorusGeometry(0.022, 0.0032, 8, 18);
    const leftLens = new THREE.Mesh(ringGeo, brassMat);
    leftLens.position.set(-0.028, 0, 0);
    const rightLens = new THREE.Mesh(ringGeo, brassMat);
    rightLens.position.set(0.028, 0, 0);
    const bridgeGeo = new THREE.CylinderGeometry(0.0025, 0.0025, 0.014, 6);
    bridgeGeo.rotateZ(Math.PI / 2);
    const bridge = new THREE.Mesh(bridgeGeo, brassMat);
    g.add(leftLens, rightLens, bridge);
    ownedGeos.push(ringGeo, bridgeGeo);
    ownedMats.push(brassMat);
  } else if (kind === "satchel") {
    const leatherMat = new THREE.MeshStandardMaterial({
      color: "#7b4f33",
      roughness: 0.92,
      metalness: 0.05,
    });
    const buckleMat = new THREE.MeshStandardMaterial({
      color: "#c49b52",
      roughness: 0.6,
      metalness: 0.3,
    });
    const bagGeo = new THREE.BoxGeometry(0.095, 0.09, 0.045);
    const bag = new THREE.Mesh(bagGeo, leatherMat);
    bag.castShadow = true;
    bag.position.set(0.115, -0.095, 0.015);
    bag.rotation.z = -0.12;
    g.add(bag);

    const buckleGeo = new THREE.BoxGeometry(0.018, 0.016, 0.008);
    const buckle = new THREE.Mesh(buckleGeo, buckleMat);
    buckle.position.set(0.115, -0.092, 0.04);
    g.add(buckle);

    const strapGeo = new THREE.TorusGeometry(0.135, 0.007, 6, 22);
    const strap = new THREE.Mesh(strapGeo, leatherMat);
    strap.position.set(0.015, 0.01, 0);
    strap.rotation.set(0.1, 0.25, 0.55);
    g.add(strap);

    ownedGeos.push(bagGeo, buckleGeo, strapGeo);
    ownedMats.push(leatherMat, buckleMat);
  }

  return g;
}

function buildCarriedProp(
  kind: Exclude<CritterPropKind, "none">,
  ownedGeos: THREE.BufferGeometry[],
  ownedMats: THREE.Material[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = `CarriedProp_${kind}`;

  if (kind === "basket") {
    const bodyGeo = new THREE.CylinderGeometry(0.085, 0.062, 0.1, 14);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: "#c69c6d",
      roughness: 0.95,
      metalness: 0,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.castShadow = true;
    g.add(body);

    const handleGeo = new THREE.TorusGeometry(0.072, 0.009, 8, 18, Math.PI);
    const handle = new THREE.Mesh(handleGeo, bodyMat);
    handle.position.y = 0.045;
    g.add(handle);

    const carrotGeo = new THREE.ConeGeometry(0.018, 0.07, 8);
    const carrotMat = new THREE.MeshStandardMaterial({
      color: "#d97a3a",
      roughness: 0.9,
      metalness: 0,
    });
    for (let i = -1; i <= 1; i++) {
      const c = new THREE.Mesh(carrotGeo, carrotMat);
      c.position.set(i * 0.026, 0.055, (i === 0 ? 1 : -1) * 0.014);
      c.rotation.z = i * 0.35;
      g.add(c);
    }
    ownedGeos.push(bodyGeo, handleGeo, carrotGeo);
    ownedMats.push(bodyMat, carrotMat);
  } else if (kind === "lantern") {
    const frameMat = new THREE.MeshStandardMaterial({
      color: "#4a3f36",
      roughness: 0.85,
      metalness: 0.1,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: "#ffe4a3",
      emissive: new THREE.Color("#ffae42"),
      emissiveIntensity: 1.4,
      roughness: 0.4,
      metalness: 0,
    });
    const glassGeo = new THREE.CylinderGeometry(0.042, 0.036, 0.09, 8);
    const glass = new THREE.Mesh(glassGeo, glassMat);
    g.add(glass);

    const capGeo = new THREE.ConeGeometry(0.054, 0.042, 8);
    const cap = new THREE.Mesh(capGeo, frameMat);
    cap.position.y = 0.062;
    g.add(cap);

    const baseGeo = new THREE.CylinderGeometry(0.046, 0.048, 0.018, 8);
    const base = new THREE.Mesh(baseGeo, frameMat);
    base.position.y = -0.052;
    g.add(base);

    ownedGeos.push(glassGeo, capGeo, baseGeo);
    ownedMats.push(frameMat, glassMat);
  } else if (kind === "timber") {
    const logGeo = new THREE.CylinderGeometry(0.034, 0.038, 0.28, 10);
    logGeo.rotateZ(Math.PI / 2);
    const logMat = new THREE.MeshStandardMaterial({
      color: "#7e5d43",
      roughness: 0.96,
      metalness: 0,
    });
    const log = new THREE.Mesh(logGeo, logMat);
    log.castShadow = true;
    g.add(log);
    ownedGeos.push(logGeo);
    ownedMats.push(logMat);
  }

  return g;
}

let sharedGltfLoader: GLTFLoader | null = null;
const gltfPromiseCache = new Map<string, Promise<GLTF>>();

function loadCachedGltf(url: string): Promise<GLTF> {
  const existing = gltfPromiseCache.get(url);
  if (existing) return existing;
  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader();
    sharedGltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  const promise = sharedGltfLoader.loadAsync(url).catch((err) => {
    gltfPromiseCache.delete(url);
    throw err;
  });
  gltfPromiseCache.set(url, promise);
  return promise;
}

/**
 * Inverted-hull ink outline material for skinned GLB critters. Expands the
 * skinned back faces along their skinned normals so the character keeps a
 * clean dip-pen contour while the post pass adds finer crease ink.
 */
function createInkOutlineMaterial(thickness: number): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    color: PAINTED_PALETTE.critter.ink,
    side: THREE.BackSide,
    toneMapped: false,
    fog: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uInkThickness = { value: thickness };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uInkThickness;"
      )
      .replace(
        "#include <skinning_vertex>",
        `#include <skinning_vertex>\ntransformed += objectNormal * uInkThickness;`
      );
  };
  material.customProgramCacheKey = () => "village-critter-ink-hull";
  material.needsUpdate = true;
  return material;
}

function mountPaintedGlb(
  container: THREE.Group,
  url: string,
  targetSpan: number,
  isDisposed: () => boolean,
  ownedMats: THREE.Material[]
): void {
  if (typeof window === "undefined") return;
  void loadCachedGltf(url)
    .then((gltf) => {
      if (isDisposed()) return;
      const model = gltf.scene.clone(true);
      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          obj.frustumCulled = false;
          const srcMats = Array.isArray(obj.material)
            ? obj.material
            : [obj.material];
          const nextMats = srcMats.map((mat) => {
            if (mat instanceof THREE.MeshStandardMaterial) {
              const cloned = mat.clone();
              cloned.roughness = 0.96;
              cloned.metalness = 0;
              cloned.envMapIntensity = 0.15;
              cloned.side = THREE.DoubleSide;
              if (cloned.map) cloned.map.colorSpace = THREE.SRGBColorSpace;
              cloned.needsUpdate = true;
              ownedMats.push(cloned);
              return cloned;
            }
            return mat;
          });
          obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
        }
      });

      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      const scale = targetSpan / maxDim;
      model.scale.setScalar(scale);
      model.position.set(
        -center.x * scale,
        -center.y * scale,
        -center.z * scale
      );

      while (container.children.length > 0) {
        container.remove(container.children[0]!);
      }
      container.add(model);
    })
    .catch(() => {
      // Keep procedural fallback if GLB fails to load
    });
}

export function createFigurineCritter(
  glbUrl: string,
  options: FigurineCritterOptions = {}
): HeroCritterInstance {
  const targetHeight = options.targetHeight ?? 0.78;
  const useSkeletalClips = options.useSkeletalClips ?? true;
  const group = new THREE.Group();
  group.name = "FigurineCritterRoot";

  // Soft sepia ground contact shadow disc
  const shadowGeo = new THREE.CircleGeometry(0.24, 28);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: "#4a3c31",
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.004;
  group.add(shadowMesh);

  // Optional watercolor studio plinth
  const ownedGeos: THREE.BufferGeometry[] = [shadowGeo];
  const ownedMats: THREE.Material[] = [shadowMat];
  if (options.includeBase) {
    const plinthGeo = new THREE.CylinderGeometry(0.46, 0.5, 0.05, 32);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: "#d9cfa8",
      roughness: 0.96,
      metalness: 0,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.025;
    plinth.receiveShadow = true;
    group.add(plinth);
    ownedGeos.push(plinthGeo);
    ownedMats.push(plinthMat);
  }

  // Whole-body motion pivot resting at y = 0
  const bodyPivot = new THREE.Group();
  bodyPivot.name = "FigurineBodyPivot";
  group.add(bodyPivot);

  // Fallback front prop anchor (replaced by hand bone socket if found in GLB)
  const propAnchor = new THREE.Group();
  propAnchor.name = "PropAnchor";
  propAnchor.position.set(0.16, 0.34, 0.14);
  bodyPivot.add(propAnchor);

  const propMeshes: Record<Exclude<CritterPropKind, "none">, THREE.Group> = {
    basket: buildCarriedProp("basket", ownedGeos, ownedMats),
    lantern: buildCarriedProp("lantern", ownedGeos, ownedMats),
    timber: buildCarriedProp("timber", ownedGeos, ownedMats),
  };
  let disposed = false;
  const isDisposed = () => disposed;
  mountPaintedGlb(
    propMeshes.timber,
    "/models/village/props/timber_bundle.glb",
    0.3,
    isDisposed,
    ownedMats
  );
  mountPaintedGlb(
    propMeshes.lantern,
    "/models/village/hero/river-lantern.glb",
    0.18,
    isDisposed,
    ownedMats
  );
  for (const mesh of Object.values(propMeshes)) {
    mesh.visible = false;
    propAnchor.add(mesh);
  }

  // Warm dusk lantern glow attached to propAnchor so it moves with the hand
  const lanternLight = new THREE.PointLight("#ffbe6b", 0, 2.2, 2);
  lanternLight.position.set(0, 0.02, 0.04);
  propAnchor.add(lanternLight);

  // Accessory anchors (track head / chest bones in world space)
  const headAccessoryAnchor = new THREE.Group();
  headAccessoryAnchor.name = "HeadAccessoryAnchor";
  bodyPivot.add(headAccessoryAnchor);

  const chestAccessoryAnchor = new THREE.Group();
  chestAccessoryAnchor.name = "ChestAccessoryAnchor";
  bodyPivot.add(chestAccessoryAnchor);

  const accessoryMeshes: Record<
    Exclude<CritterAccessoryKind, "none">,
    THREE.Group
  > = {
    sunhat: buildAccessory("sunhat", ownedGeos, ownedMats),
    spectacles: buildAccessory("spectacles", ownedGeos, ownedMats),
    satchel: buildAccessory("satchel", ownedGeos, ownedMats),
  };
  accessoryMeshes.sunhat.position.set(0, 0.135, 0.005);
  mountPaintedGlb(
    accessoryMeshes.sunhat,
    "/models/village/props/sunhat.glb",
    0.29,
    isDisposed,
    ownedMats
  );
  accessoryMeshes.spectacles.position.set(0, 0.068, 0.088);
  headAccessoryAnchor.add(accessoryMeshes.sunhat, accessoryMeshes.spectacles);
  chestAccessoryAnchor.add(accessoryMeshes.satchel);
  for (const mesh of Object.values(accessoryMeshes)) {
    mesh.visible = false;
  }

  let anim: CritterAnimState = options.initialAnim ?? "idle";
  let prop: CritterPropKind = options.initialProp ?? "none";
  let accessory: CritterAccessoryKind = "none";
  let loadedScene: THREE.Object3D | null = null;
  let rightHandBone: THREE.Object3D | null = null;
  let leftHandBone: THREE.Object3D | null = null;
  let headBone: THREE.Object3D | null = null;
  let chestBone: THREE.Object3D | null = null;
  let earLeftBone: THREE.Object3D | null = null;
  let earRightBone: THREE.Object3D | null = null;
  let headMicro: MicroBoneState | null = null;
  let earLeftMicro: MicroBoneState | null = null;
  let earRightMicro: MicroBoneState | null = null;
  let leftFootBone: THREE.Object3D | null = null;
  let rightFootBone: THREE.Object3D | null = null;
  let microTime = 0;
  const microState = createCritterMicroState();
  const microEuler = new THREE.Euler();
  const microQuat = new THREE.Quaternion();
  let mixer: THREE.AnimationMixer | null = null;
  const actions: Partial<Record<CritterAnimState, THREE.AnimationAction>> = {};
  let activeAction: THREE.AnimationAction | null = null;
  const modelMaterials: THREE.MeshStandardMaterial[] = [];

  const syncPropVisibility = () => {
    for (const [k, mesh] of Object.entries(propMeshes)) {
      mesh.visible = k === prop;
    }
  };
  syncPropVisibility();

  const syncAccessoryVisibility = () => {
    for (const [k, mesh] of Object.entries(accessoryMeshes)) {
      mesh.visible = k === accessory;
    }
  };
  syncAccessoryVisibility();

  const syncSkeletalAction = (next: CritterAnimState) => {
    if (!mixer) return;
    const nextAction = actions[next] ?? actions.idle ?? null;
    if (!nextAction || nextAction === activeAction) return;
    nextAction.reset().fadeIn(0.22).play();
    activeAction?.fadeOut(0.22);
    activeAction = nextAction;
  };

  if (typeof window !== "undefined") {
    void loadCachedGltf(glbUrl)
      .then((gltf) => {
      if (disposed) return;
      const root = cloneSkinned(gltf.scene);
      const clips = gltf.animations.map((c) => c.clone());
      const skinnedMeshes: THREE.SkinnedMesh[] = [];

      // Normalize character materials to shared three-tone cel pigments
      // (lit / shade / deep fold) while preserving their painted texture maps.
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        if (obj instanceof THREE.SkinnedMesh) skinnedMeshes.push(obj);

        const srcMats = Array.isArray(obj.material)
          ? obj.material
          : [obj.material];
        const nextMats = srcMats.map((m) => {
          const map =
            "map" in m && m.map instanceof THREE.Texture ? m.map : null;
          if (map) {
            map.colorSpace = THREE.SRGBColorSpace;
          }
          const cel = createPaintedCritterMaterial({
            map,
            side: THREE.DoubleSide,
          });
          modelMaterials.push(cel);
          return cel;
        });

        obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
      });

      // Wire embedded skeletal clips (e.g. Mixamo / UniRig) BEFORE measuring bounds
      // so the ground offset uses the actual posed foot height, not the centered bind pose.
      if (useSkeletalClips && clips.length > 0) {
        mixer = new THREE.AnimationMixer(root);
        for (const state of Object.keys(CLIP_MATCHERS) as CritterAnimState[]) {
          const clip = clips.find((c) =>
            CLIP_MATCHERS[state].test(c.name)
          );
          if (clip) {
            // Lock horizontal root motion on Hips so Mixamo clips walk cleanly
            // in place instead of drifting forward and snapping back on loop.
            // Blender/Mixamo Armature is rotated +90° X, so Hips local Y is
            // world-forward and local Z is world-up.
            const hipsBone =
              root.getObjectByName("mixamorig:Hips") ??
              root.getObjectByName("mixamorigHips");
            const zIsUp =
              hipsBone?.parent != null &&
              Math.abs(hipsBone.parent.quaternion.x) > 0.5;
            const forwardIdx = zIsUp ? 1 : 2;
            for (const track of clip.tracks) {
              if (/hips\.position$/i.test(track.name)) {
                const values = track.values;
                const x0 = values[0] ?? 0;
                const f0 = values[forwardIdx] ?? 0;
                for (let i = 0; i < values.length; i += 3) {
                  values[i] = x0;
                  values[i + forwardIdx] = f0;
                }
              }
            }
            actions[state] = mixer.clipAction(clip);
          }
        }
        syncSkeletalAction(anim);
        mixer.update(0);
      }

      // Fit to targetHeight and rest feet cleanly at y = 0.
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const scale = size.y > 0.0001 ? targetHeight / size.y : 1;
      root.scale.setScalar(scale);

      // For Mixamo skeletons, the Hips animation track already grounds the feet at y = 0,
      // while Box3.setFromObject measures the centered bind-pose (-0.5..+0.5).
      const hasMixamo = Boolean(
        root.getObjectByName("mixamorig:Hips") ??
          root.getObjectByName("mixamorigHips")
      );
      root.position.set(
        -center.x * scale,
        hasMixamo ? 0.12 * scale : -box.min.y * scale,
        -center.z * scale
      );
      root.updateMatrixWorld(true);

      // Clean dip-pen contour around the 3D character: inverted-hull outline
      // sharing each skinned mesh's skeleton and geometry.
      if (skinnedMeshes.length > 0) {
        const inkMaterial = createInkOutlineMaterial(
          Math.max(0.0005, size.y * 0.011)
        );
        ownedMats.push(inkMaterial);
        for (const mesh of skinnedMeshes) {
          if (!mesh.parent) continue;
          const outline = new THREE.SkinnedMesh(mesh.geometry, inkMaterial);
          outline.name = `${mesh.name || "critter"}_inkOutline`;
          outline.bind(mesh.skeleton, mesh.bindMatrix);
          outline.bindMode = mesh.bindMode;
          outline.position.copy(mesh.position);
          outline.quaternion.copy(mesh.quaternion);
          outline.scale.copy(mesh.scale);
          outline.matrixAutoUpdate = mesh.matrixAutoUpdate;
          outline.frustumCulled = false;
          outline.castShadow = false;
          outline.receiveShadow = false;
          outline.renderOrder = mesh.renderOrder;
          mesh.parent.add(outline);
        }
      }

      // Track hand, head, chest, and foot bones for props, accessories, and grounding
      rightHandBone = findFirstBone(root, RIGHT_HAND_SOCKET_NAMES);
      leftHandBone = findFirstBone(root, LEFT_HAND_SOCKET_NAMES);
      headBone = findFirstBone(root, HEAD_BONE_NAMES);
      chestBone = findFirstBone(root, CHEST_BONE_NAMES);
      const boneObjects: THREE.Object3D[] = [];
      root.traverse((obj) => {
        if ((obj as THREE.Bone).isBone === true) boneObjects.push(obj);
      });
      earLeftBone =
        boneObjects.find((obj) => /(?:ear.*l|l.*ear)/i.test(obj.name)) ??
        null;
      earRightBone =
        boneObjects.find(
          (obj) =>
            obj !== earLeftBone && /(?:ear.*r|r.*ear)/i.test(obj.name)
        ) ?? null;
      const makeMicroBone = (
        bone: THREE.Object3D | null
      ): MicroBoneState | null =>
        bone
          ? {
              bone,
              rest: bone.quaternion.clone(),
              last: bone.quaternion.clone(),
            }
          : null;
      headMicro = makeMicroBone(headBone);
      earLeftMicro = makeMicroBone(earLeftBone);
      earRightMicro = makeMicroBone(earRightBone);
      leftFootBone =
        root.getObjectByName("mixamorig:LeftToeBase") ??
        root.getObjectByName("mixamorigLeftToeBase") ??
        root.getObjectByName("mixamorig:LeftFoot") ??
        null;
      rightFootBone =
        root.getObjectByName("mixamorig:RightToeBase") ??
        root.getObjectByName("mixamorigRightToeBase") ??
        root.getObjectByName("mixamorig:RightFoot") ??
        null;

      loadedScene = root;
      bodyPivot.add(root);
    })
    .catch((err) => {
      console.error("[FigurineCritter] Failed to load GLB:", glbUrl, err);
    });
  }

  const tmpHandR = new THREE.Vector3();
  const tmpHandL = new THREE.Vector3();
  const tmpFootL = new THREE.Vector3();
  const tmpFootR = new THREE.Vector3();
  const tmpBonePos = new THREE.Vector3();
  const tmpBoneQuat = new THREE.Quaternion();
  const tmpPivotQuat = new THREE.Quaternion();

  const applyMicroBoneDelta = (
    state: MicroBoneState | null,
    x: number,
    y: number,
    z: number
  ): void => {
    if (!state) return;
    // Bones animated by the active clip are reset by the mixer each frame; if
    // the mixer left this bone untouched, restore its rest pose so the small
    // delta never accumulates into an unwanted spin.
    if (state.bone.quaternion.equals(state.last)) {
      state.bone.quaternion.copy(state.rest);
    }
    microEuler.set(x, y, z);
    microQuat.setFromEuler(microEuler);
    state.bone.quaternion.multiply(microQuat);
    state.last.copy(state.bone.quaternion);
  };

  return {
    group,
    setAnim(next: CritterAnimState) {
      anim = next;
      syncSkeletalAction(next);
    },
    setProp(next: CritterPropKind) {
      prop = next;
      syncPropVisibility();
    },
    setAccessory(next: CritterAccessoryKind) {
      accessory = next;
      syncAccessoryVisibility();
    },
    update(elapsed: number, dt: number, duskFactor: number) {
      const stepDt = Number.isFinite(dt)
        ? Math.min(Math.max(dt, 0), 0.1)
        : 0;
      microTime += stepDt;
      evaluateCritterMicro(anim, microTime, microState);
      if (mixer && activeAction) {
        mixer.update(dt);
        bodyPivot.position.y = 0;
        bodyPivot.scale.set(1, 1, 1);
        bodyPivot.rotation.set(0, 0, 0);
        // Keep the lowest foot planted flush on y = 0 across all Mixamo clips
        if (loadedScene && leftFootBone && rightFootBone) {
          loadedScene.updateMatrixWorld(true);
          leftFootBone.getWorldPosition(tmpFootL);
          rightFootBone.getWorldPosition(tmpFootR);
          bodyPivot.worldToLocal(tmpFootL);
          bodyPivot.worldToLocal(tmpFootR);
          const lowestFootY = Math.min(tmpFootL.y, tmpFootR.y);
          const soleClearance = 0.028;
          loadedScene.position.y += soleClearance - lowestFootY;
          loadedScene.updateMatrixWorld(true);
        }
        // Secondary micro motion: gentle breathing/sway, ear twitch, nods
        // and celebrate bounce layered additively over the skeletal clip.
        bodyPivot.position.y = microState.bob;
        bodyPivot.scale.set(
          1 - Math.abs(microState.breathe) * 0.006,
          1 + microState.breathe * 0.014,
          1 - Math.abs(microState.breathe) * 0.006
        );
        bodyPivot.rotation.set(
          microState.nod * 0.6,
          0,
          microState.sway * 0.018
        );
        applyMicroBoneDelta(
          headMicro,
          microState.nod * 0.5,
          0,
          microState.sway * 0.01
        );
        applyMicroBoneDelta(
          earLeftMicro,
          microState.earLeftX,
          0,
          microState.earLeftZ
        );
        applyMicroBoneDelta(
          earRightMicro,
          microState.earRightX,
          0,
          microState.earRightZ
        );
        // Position carried props: timber cradles across BOTH hands; basket/lantern hang from right hand
        if (prop === "timber" && rightHandBone && leftHandBone) {
          rightHandBone.getWorldPosition(tmpHandR);
          leftHandBone.getWorldPosition(tmpHandL);
          bodyPivot.worldToLocal(tmpHandR);
          bodyPivot.worldToLocal(tmpHandL);
          propAnchor.position.set(
            (tmpHandR.x + tmpHandL.x) * 0.5,
            (tmpHandR.y + tmpHandL.y) * 0.5 + 0.025,
            (tmpHandR.z + tmpHandL.z) * 0.5 + 0.035
          );
          propAnchor.rotation.set(
            0,
            Math.atan2(tmpHandL.z - tmpHandR.z, tmpHandL.x - tmpHandR.x),
            0
          );
        } else if (rightHandBone) {
          rightHandBone.getWorldPosition(tmpHandR);
          bodyPivot.worldToLocal(tmpHandR);
          propAnchor.position.set(
            tmpHandR.x,
            tmpHandR.y - 0.06,
            tmpHandR.z + 0.03
          );
          propAnchor.rotation.set(0, 0, 0);
        }

        // Sync head & chest accessories to their respective bones
        bodyPivot.getWorldQuaternion(tmpPivotQuat).invert();
        if (headBone) {
          headBone.getWorldPosition(tmpBonePos);
          headBone.getWorldQuaternion(tmpBoneQuat);
          bodyPivot.worldToLocal(tmpBonePos);
          headAccessoryAnchor.position.copy(tmpBonePos);
          headAccessoryAnchor.quaternion.copy(tmpPivotQuat).multiply(tmpBoneQuat);
        }
        if (chestBone) {
          chestBone.getWorldPosition(tmpBonePos);
          chestBone.getWorldQuaternion(tmpBoneQuat);
          bodyPivot.worldToLocal(tmpBonePos);
          chestAccessoryAnchor.position.copy(tmpBonePos);
          chestAccessoryAnchor.quaternion
            .copy(tmpPivotQuat)
            .multiply(tmpBoneQuat);
        }
      } else {
        // Stationary fallback anims run on the accumulated micro clock so
        // idle breathing/twitching never freezes between navigations.
        const fallbackTime = anim === "walk" ? elapsed : microTime;
        let y = 0;
        let sx = 1;
        let sy = 1;
        let sz = 1;
        let rx = 0;
        let ry = 0;
        let rz = 0;

        if (anim === "idle") {
          const breath = Math.sin(fallbackTime * 2.1);
          const sway = Math.sin(fallbackTime * 1.05);
          sy = 1 + breath * 0.018;
          sx = 1 - breath * 0.009;
          sz = 1 - breath * 0.009;
          rz = sway * 0.025;
          ry = Math.sin(fallbackTime * 0.65) * 0.05;
        } else if (anim === "walk") {
          const cycle = (fallbackTime * 2.35) % 1;
          const hop = Math.sin(cycle * Math.PI);
          const stepSign = Math.floor(fallbackTime * 2.35) % 2 === 0 ? 1 : -1;
          y = hop * hop * 0.095;
          const stretch = (hop - 0.35) * 0.09;
          sy = 1 + stretch;
          sx = 1 - stretch * 0.45;
          sz = 1 - stretch * 0.45;
          rx = 0.06 + hop * 0.04;
          rz = stepSign * Math.sin(cycle * Math.PI) * 0.085;
          ry = stepSign * Math.sin(cycle * Math.PI) * 0.05;
        } else if (anim === "carry") {
          const cycle = (fallbackTime * 1.7) % 1;
          const hop = Math.sin(cycle * Math.PI);
          const stepSign = Math.floor(fallbackTime * 1.7) % 2 === 0 ? 1 : -1;
          y = hop * hop * 0.042;
          const squash = -0.025 + (hop - 0.4) * 0.055;
          sy = 1 + squash;
          sx = 1 - squash * 0.5;
          sz = 1 - squash * 0.5;
          rx = 0.09;
          rz = stepSign * hop * 0.07;
        } else if (anim === "chat") {
          const talk = Math.sin(fallbackTime * 5.2);
          const nod = Math.sin(fallbackTime * 3.1);
          const miniHop = Math.max(0, Math.sin(fallbackTime * 2.6)) ** 3;
          y = miniHop * 0.035;
          sy = 1 + talk * 0.02 + miniHop * 0.04;
          sx = 1 - talk * 0.01;
          sz = 1 - talk * 0.01;
          rx = nod * 0.045;
          rz = Math.sin(fallbackTime * 1.8) * 0.06;
          ry = Math.sin(fallbackTime * 1.4) * 0.14;
        } else if (anim === "celebrate") {
          const cycle = (fallbackTime * 2.8) % 1;
          const hop = Math.sin(cycle * Math.PI);
          y = hop * 0.15;
          const stretch = (hop - 0.3) * 0.14;
          sy = 1 + stretch;
          sx = 1 - stretch * 0.45;
          sz = 1 - stretch * 0.45;
          rz = Math.sin(fallbackTime * 5.6) * 0.11;
          ry = Math.sin(fallbackTime * 2.8) * 0.22;
        }

        bodyPivot.position.y = y;
        bodyPivot.scale.set(sx, sy, sz);
        bodyPivot.rotation.set(rx, ry, rz);

        const shadowScale = Math.max(0.7, 1 - y * 1.6);
        shadowMesh.scale.setScalar(shadowScale);
        shadowMat.opacity = Math.max(0.12, 0.28 - y * 0.9);
      }

      // Smooth dusk tinting is handled in the shared cel shader via uDusk.
      const clampedDusk = Math.max(0, Math.min(1, duskFactor));

      // Warm flickering dusk lantern glow
      const flicker = 0.9 + 0.1 * Math.sin(elapsed * 11.3);
      lanternLight.intensity =
        prop === "lantern"
          ? (0.55 + clampedDusk * 1.25) * flicker
          : clampedDusk * 0.25 * flicker;
    },
    dispose() {
      disposed = true;
      mixer?.stopAllAction();
      mixer = null;
      activeAction = null;
      if (loadedScene) {
        bodyPivot.remove(loadedScene);
        loadedScene = null;
      }
      for (const mat of modelMaterials) {
        mat.dispose();
      }
      modelMaterials.length = 0;
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      group.clear();
    },
  };
}
