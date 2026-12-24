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
import { SimplifyModifier } from "three/addons/modifiers/SimplifyModifier.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import { mergeStaticGroup } from "../batch";
import {
  createCritterMicroState,
  evaluateCritterMicro,
} from "./critterMicro";
import {
  computeFootContactInto,
  createCritterGesturePose,
  createCritterWorkshopControls,
  createCritterWorkshopFrame,
  evaluateCritterGesture,
  evaluateGaze,
  evaluateLocomotionWorkshop,
  evaluatePropLift,
  normalizeCritterWorkshopControls,
  type CritterGesture,
  type CritterWorkshopControls,
} from "./critterWorkshop";
import type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
  HeroCritterInstance,
} from "./critterContract";
import { createPaintedCritterMaterial } from "../paint";
import { PAINTED_PALETTE } from "../palette";
import {
  registerLanternGlowSource,
  unregisterLanternGlowSource,
} from "../lanternLights";

export interface FigurineCritterOptions {
  targetHeight?: number;
  includeBase?: boolean;
  initialAnim?: CritterAnimState;
  initialProp?: CritterPropKind;
  initialAccessory?: CritterAccessoryKind;
  /** Play embedded skeletal clips via AnimationMixer when present (default: true). */
  useSkeletalClips?: boolean;
  /** Cast real shadow-map shadows from the high-poly GLB meshes (default: true). */
  modelCastShadow?: boolean;
  /**
   * Draw the inverted-hull ink outline duplicate of each skinned mesh
   * (default: true). Live-village critters disable it because the post-process
   * already inks their silhouettes and the duplicate doubles skinned triangles.
   */
  includeInkOutline?: boolean;
  /**
   * Mount the high-poly GLB carried props/accessories (default: true). Live
   * village critters keep the lightweight procedural props instead.
   */
  useGlbProps?: boolean;
  /**
   * Optional live-village meshopt LOD: fraction of skinned triangles to keep
   * (0.15..1, default 1 = full hero geometry for Hero Studio). Simplified
   * geometries are cached and shared per source asset.
   */
  simplifyRatio?: number;
  /**
   * Attach a per-critter PointLight for the lantern glow (default: true, used
   * by Hero Studio). Live village critters pass false and register a glow
   * source with the scene's fixed light pool instead, keeping the shader's
   * point-light count stable.
   */
  includeLanternLight?: boolean;
}

const seenCritterMaterialSignatures = new Set<string>();
let figurineMaterialRevision = 0;

function noteCritterMaterialProgram(map: boolean, side: THREE.Side): void {
  const signature = `cel:${map ? 1 : 0}:${side}`;
  if (seenCritterMaterialSignatures.has(signature)) return;
  seenCritterMaterialSignatures.add(signature);
  figurineMaterialRevision += 1;
}

/**
 * Monotonic revision bumped when a new skinned critter material program is
 * first required (e.g. the first GLB resolves). The live scene watches this to
 * precompile new shader variants off the visible frame path.
 */
export function getFigurineMaterialRevision(): number {
  return figurineMaterialRevision;
}

interface MicroBoneState {
  bone: THREE.Object3D;
  /** Last clean pose before the additive micro/workshop delta was applied. */
  base: THREE.Quaternion;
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
  harvest: /harvest|dig|plant|tend|forag/i,
};

export const RIGHT_HAND_SOCKET_NAMES = [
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

const RIGHT_ARM_BONE_NAMES = [
  "mixamorig:RightArm",
  "mixamorigRightArm",
  "RightArm",
  "upper_arm.R",
];
const LEFT_ARM_BONE_NAMES = [
  "mixamorig:LeftArm",
  "mixamorigLeftArm",
  "LeftArm",
  "upper_arm.L",
];
const RIGHT_FOREARM_BONE_NAMES = [
  "mixamorig:RightForeArm",
  "mixamorigRightForeArm",
  "RightForeArm",
  "forearm.R",
  "lower_arm.R",
];
const LEFT_FOREARM_BONE_NAMES = [
  "mixamorig:LeftForeArm",
  "mixamorigLeftForeArm",
  "LeftForeArm",
  "forearm.L",
  "lower_arm.L",
];

type SocialIkSide = "left" | "right";

interface SocialIkBoneState {
  bone: THREE.Object3D;
  base: THREE.Quaternion;
  applied: boolean;
}

interface SocialIkArm {
  upper: THREE.Object3D;
  fore: THREE.Object3D;
  hand: THREE.Object3D;
  upperState: SocialIkBoneState;
  foreState: SocialIkBoneState;
}

interface FigurineSocialController {
  targetHeight: number;
  targetLeft: THREE.Vector3;
  targetRight: THREE.Vector3;
  hasLeft: boolean;
  hasRight: boolean;
  armLeft: SocialIkArm | null;
  armRight: SocialIkArm | null;
}

const figurineSocialControllers = new WeakMap<
  THREE.Object3D,
  FigurineSocialController
>();

/** World-space grip target for one paw; solved to the two-bone arm after the clip. */
export function setFigurineCritterGripTarget(
  root: THREE.Object3D,
  side: SocialIkSide,
  x: number,
  y: number,
  z: number
): void {
  const controller = figurineSocialControllers.get(root);
  if (!controller) return;
  if (side === "left") {
    controller.targetLeft.set(x, y, z);
    controller.hasLeft = true;
  } else {
    controller.targetRight.set(x, y, z);
    controller.hasRight = true;
  }
}

export function clearFigurineCritterGripTargets(root: THREE.Object3D): void {
  const controller = figurineSocialControllers.get(root);
  if (!controller) return;
  controller.hasLeft = false;
  controller.hasRight = false;
}

export function getFigurineCritterVisualHeight(root: THREE.Object3D): number {
  const controller = figurineSocialControllers.get(root);
  const targetHeight = controller?.targetHeight ?? 0.78;
  const scale = root.getWorldScale(socialScaleScratch).y;
  return targetHeight * (Number.isFinite(scale) && scale > 0 ? scale : 1);
}

const socialScaleScratch = new THREE.Vector3();
const ikShoulder = new THREE.Vector3();
const ikElbow = new THREE.Vector3();
const ikWrist = new THREE.Vector3();
const ikDir = new THREE.Vector3();
const ikPole = new THREE.Vector3();
const ikElbowTarget = new THREE.Vector3();
const ikHandTarget = new THREE.Vector3();
const ikCurDir = new THREE.Vector3();
const ikWantDir = new THREE.Vector3();
const ikDelta = new THREE.Quaternion();
const ikWorldQuat = new THREE.Quaternion();
const ikDesiredQuat = new THREE.Quaternion();
const ikParentQuat = new THREE.Quaternion();

function restoreSocialIkArm(arm: SocialIkArm | null): void {
  if (!arm) return;
  if (arm.upperState.applied) {
    arm.upper.quaternion.copy(arm.upperState.base);
    arm.upperState.applied = false;
  }
  if (arm.foreState.applied) {
    arm.fore.quaternion.copy(arm.foreState.base);
    arm.foreState.applied = false;
  }
}

function restoreSocialIk(controller: FigurineSocialController): void {
  restoreSocialIkArm(controller.armLeft);
  restoreSocialIkArm(controller.armRight);
}

function solveSocialArmIk(arm: SocialIkArm, target: THREE.Vector3): void {
  const upper = arm.upper;
  const fore = arm.fore;
  const hand = arm.hand;
  upper.getWorldPosition(ikShoulder);
  fore.getWorldPosition(ikElbow);
  hand.getWorldPosition(ikWrist);
  const upperLen = ikShoulder.distanceTo(ikElbow);
  const foreLen = ikElbow.distanceTo(ikWrist);
  if (upperLen < 1e-5 || foreLen < 1e-5) return;

  ikDir.copy(target).sub(ikShoulder);
  const rawDist = ikDir.length();
  if (rawDist < 1e-5) {
    ikDir.set(0, 0, 1);
  } else {
    ikDir.multiplyScalar(1 / rawDist);
  }
  const clampedDist = Math.min(
    Math.max(rawDist, Math.abs(upperLen - foreLen) + 1e-4),
    upperLen + foreLen - 1e-4
  );
  const along =
    (upperLen * upperLen - foreLen * foreLen + clampedDist * clampedDist) /
    (2 * clampedDist);
  const bend = Math.sqrt(Math.max(0, upperLen * upperLen - along * along));

  // Keep the animated elbow bend plane when possible; fall back to a natural
  // down/back bend for a straight clip arm reaching a chest/waist target.
  ikPole.copy(ikElbow).sub(ikShoulder);
  ikPole.addScaledVector(ikDir, -ikPole.dot(ikDir));
  if (ikPole.lengthSq() < 1e-8) {
    ikPole.set(0, -1, 0);
    ikPole.addScaledVector(ikDir, -ikPole.dot(ikDir));
    if (ikPole.lengthSq() < 1e-8) {
      ikPole.set(1, 0, 0);
      ikPole.addScaledVector(ikDir, -ikPole.dot(ikDir));
    }
  }
  ikPole.normalize();
  ikElbowTarget
    .copy(ikShoulder)
    .addScaledVector(ikDir, along)
    .addScaledVector(ikPole, bend);

  ikCurDir.copy(ikElbow).sub(ikShoulder).normalize();
  ikWantDir.copy(ikElbowTarget).sub(ikShoulder).normalize();
  ikDelta.setFromUnitVectors(ikCurDir, ikWantDir);
  upper.getWorldQuaternion(ikWorldQuat);
  ikDesiredQuat.copy(ikDelta).multiply(ikWorldQuat);
  if (upper.parent) {
    upper.parent.getWorldQuaternion(ikParentQuat);
    ikParentQuat.invert();
    upper.quaternion.copy(ikParentQuat).multiply(ikDesiredQuat);
  } else {
    upper.quaternion.copy(ikDesiredQuat);
  }
  upper.updateWorldMatrix(true, true);

  fore.getWorldPosition(ikElbow);
  hand.getWorldPosition(ikWrist);
  ikHandTarget.copy(ikShoulder).addScaledVector(ikDir, clampedDist);
  ikCurDir.copy(ikWrist).sub(ikElbow).normalize();
  ikWantDir.copy(ikHandTarget).sub(ikElbow).normalize();
  ikDelta.setFromUnitVectors(ikCurDir, ikWantDir);
  fore.getWorldQuaternion(ikWorldQuat);
  ikDesiredQuat.copy(ikDelta).multiply(ikWorldQuat);
  if (fore.parent) {
    fore.parent.getWorldQuaternion(ikParentQuat);
    ikParentQuat.invert();
    fore.quaternion.copy(ikParentQuat).multiply(ikDesiredQuat);
  } else {
    fore.quaternion.copy(ikDesiredQuat);
  }
  fore.updateWorldMatrix(true, true);
}

function applySocialIkArm(
  arm: SocialIkArm | null,
  hasTarget: boolean,
  target: THREE.Vector3
): void {
  if (!arm) return;
  arm.upperState.base.copy(arm.upper.quaternion);
  arm.foreState.base.copy(arm.fore.quaternion);
  if (!hasTarget) return;
  arm.upperState.applied = true;
  arm.foreState.applied = true;
  solveSocialArmIk(arm, target);
}

function applySocialIk(controller: FigurineSocialController): void {
  applySocialIkArm(controller.armLeft, controller.hasLeft, controller.targetLeft);
  applySocialIkArm(
    controller.armRight,
    controller.hasRight,
    controller.targetRight
  );
}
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
    body.castShadow = false;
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
    log.castShadow = false;
    g.add(log);
    ownedGeos.push(logGeo);
    ownedMats.push(logMat);
  }

  // Tiny carried props skip the shadow pass; merge each colour into one
  // shared-material draw while keeping the named prop group.
  mergeStaticGroup(g, {
    respectMeshShadowFlags: true,
    shouldDisposeGeometry: () => false,
  });
  for (const child of g.children) {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh === true && mesh.geometry) ownedGeos.push(mesh.geometry);
  }
  return g;
}

let sharedGltfLoader: GLTFLoader | null = null;
const gltfPromiseCache = new Map<string, Promise<GLTF>>();
const simplifiedGeometryCache = new Map<
  string,
  Promise<THREE.BufferGeometry | null>
>();

function simplifyGeometryLod(
  source: THREE.BufferGeometry,
  ratio: number
): Promise<THREE.BufferGeometry | null> {
  const keep = Math.min(1, Math.max(0.15, ratio));
  if (keep >= 0.999) return Promise.resolve(null);
  const position = source.getAttribute("position");
  if (!position || position.count < 60) return Promise.resolve(null);
  const key = `${source.uuid}:${keep.toFixed(2)}`;
  const cached = simplifiedGeometryCache.get(key);
  if (cached) return cached;
  const removeCount = Math.max(1, Math.floor(position.count * (1 - keep)));
  const promise = new SimplifyModifier()
    .modify(source, removeCount)
    .then((simplified) => {
      simplified.name = `${source.name || "critter"}_lod`;
      return simplified;
    })
    .catch(() => null);
  simplifiedGeometryCache.set(key, promise);
  return promise;
}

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
  ownedMats: THREE.Material[],
  modelCastShadow = true
): void {
  if (typeof window === "undefined") return;
  void loadCachedGltf(url)
    .then((gltf) => {
      if (isDisposed()) return;
      const model = gltf.scene.clone(true);
      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = modelCastShadow;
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
  const modelCastShadow = options.modelCastShadow ?? true;
  const includeInkOutline = options.includeInkOutline ?? true;
  const useGlbProps = options.useGlbProps ?? true;
  const rawSimplifyRatio = options.simplifyRatio ?? 1;
  const simplifyRatio = Number.isFinite(rawSimplifyRatio)
    ? Math.min(1, Math.max(0.15, rawSimplifyRatio))
    : 1;
  const group = new THREE.Group();
  group.name = "FigurineCritterRoot";
  figurineSocialControllers.set(group, {
    targetHeight,
    targetLeft: new THREE.Vector3(),
    targetRight: new THREE.Vector3(),
    hasLeft: false,
    hasRight: false,
    armLeft: null,
    armRight: null,
  });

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
  if (useGlbProps) {
    mountPaintedGlb(
      propMeshes.timber,
      "/models/village/props/timber_bundle.glb",
      0.3,
      isDisposed,
      ownedMats,
      modelCastShadow
    );
    mountPaintedGlb(
      propMeshes.lantern,
      "/models/village/hero/river-lantern.glb",
      0.18,
      isDisposed,
      ownedMats,
      modelCastShadow
    );
  }
  for (const mesh of Object.values(propMeshes)) {
    mesh.visible = false;
    propAnchor.add(mesh);
  }

  // Warm dusk lantern glow attached to propAnchor so it moves with the hand.
  // Live village critters skip the per-critter PointLight (which would change
  // the scene's shader light count on spawn/visibility changes) and register
  // with the scene's fixed-size lantern light pool instead.
  const includeLanternLight = options.includeLanternLight ?? true;
  const lanternLight = includeLanternLight
    ? new THREE.PointLight("#ffbe6b", 0, 2.2, 2)
    : null;
  if (lanternLight) {
    lanternLight.position.set(0, 0.02, 0.04);
    propAnchor.add(lanternLight);
  }
  const lanternGlowSource = includeLanternLight
    ? null
    : registerLanternGlowSource(group, propAnchor);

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
  if (useGlbProps) {
    mountPaintedGlb(
      accessoryMeshes.sunhat,
      "/models/village/props/sunhat.glb",
      0.29,
      isDisposed,
      ownedMats,
      modelCastShadow
    );
  }
  accessoryMeshes.spectacles.position.set(0, 0.068, 0.088);
  headAccessoryAnchor.add(accessoryMeshes.sunhat, accessoryMeshes.spectacles);
  chestAccessoryAnchor.add(accessoryMeshes.satchel);
  for (const mesh of Object.values(accessoryMeshes)) {
    mesh.visible = false;
  }

  let anim: CritterAnimState = options.initialAnim ?? "idle";
  let prop: CritterPropKind = options.initialProp ?? "none";
  let accessory: CritterAccessoryKind = options.initialAccessory ?? "none";
  let loadedScene: THREE.Object3D | null = null;
  let loadedBaseY = 0;
  let rightHandBone: THREE.Object3D | null = null;
  let leftHandBone: THREE.Object3D | null = null;
  let headBone: THREE.Object3D | null = null;
  let chestBone: THREE.Object3D | null = null;
  let rightArmBone: THREE.Object3D | null = null;
  let leftArmBone: THREE.Object3D | null = null;
  let rightForeArmBone: THREE.Object3D | null = null;
  let leftForeArmBone: THREE.Object3D | null = null;
  let earLeftBone: THREE.Object3D | null = null;
  let earRightBone: THREE.Object3D | null = null;
  let headMicro: MicroBoneState | null = null;
  let earLeftMicro: MicroBoneState | null = null;
  let earRightMicro: MicroBoneState | null = null;
  let rightArmMicro: MicroBoneState | null = null;
  let leftArmMicro: MicroBoneState | null = null;
  let leftFootBone: THREE.Object3D | null = null;
  let rightFootBone: THREE.Object3D | null = null;
  let microTime = 0;
  let gestureClock = 0;
  let currentGesture: CritterGesture = "none";
  let gestureProgress: number | null = null;
  const workshopControls = createCritterWorkshopControls({
    weight: 0.25,
    propLift: 0,
  });
  const workshopFrame = createCritterWorkshopFrame();
  const gesturePose = createCritterGesturePose();
  let propLiftTransition = prop === "none" ? 0 : 1;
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

  const syncSkeletalAction = (
    next: CritterAnimState,
    immediate = false
  ) => {
    if (!mixer) return;
    const nextAction = actions[next] ?? actions.idle ?? null;
    if (!nextAction || nextAction === activeAction) return;
    if (immediate && !activeAction) {
      // First clip should pose the character immediately (important for paused
      // capture URLs and mount frames) instead of fading in from the bind pose.
      nextAction.reset().play();
      nextAction.setEffectiveWeight(1);
    } else {
      nextAction.reset().fadeIn(0.22).play();
      activeAction?.fadeOut(0.22);
    }
    activeAction = nextAction;
  };

  if (typeof window !== "undefined") {
    void loadCachedGltf(glbUrl)
      .then(async (gltf) => {
      if (disposed) return;
      let lodGeometries: Map<THREE.BufferGeometry, THREE.BufferGeometry> | null =
        null;
      if (simplifyRatio < 0.999) {
        const sourceGeometries = new Set<THREE.BufferGeometry>();
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.geometry) {
            sourceGeometries.add(obj.geometry as THREE.BufferGeometry);
          }
        });
        const resolved = await Promise.all(
          [...sourceGeometries].map(async (source) => {
            const simplified = await simplifyGeometryLod(source, simplifyRatio);
            return [source, simplified] as const;
          })
        );
        if (disposed) return;
        lodGeometries = new Map();
        for (const [source, simplified] of resolved) {
          if (simplified) lodGeometries.set(source, simplified);
        }
      }
      const root = cloneSkinned(gltf.scene);
      if (lodGeometries && lodGeometries.size > 0) {
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const lod = lodGeometries!.get(
            obj.geometry as THREE.BufferGeometry
          );
          if (lod) obj.geometry = lod;
        });
      }
      const clips = gltf.animations.map((c) => c.clone());
      const skinnedMeshes: THREE.SkinnedMesh[] = [];

      // Normalize character materials to shared three-tone cel pigments
      // (lit / shade / deep fold) while preserving their painted texture maps.
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.castShadow = modelCastShadow;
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
          noteCritterMaterialProgram(Boolean(map), THREE.DoubleSide);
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
            // world-forward and local Z is world-up. Idle loops in place and
            // keeps its lateral weight-shift sway intact.
            const hipsBone =
              root.getObjectByName("mixamorig:Hips") ??
              root.getObjectByName("mixamorigHips");
            const zIsUp =
              hipsBone?.parent != null &&
              Math.abs(hipsBone.parent.quaternion.x) > 0.5;
            const forwardIdx = zIsUp ? 1 : 2;
            if (state !== "idle") {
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
            }
            actions[state] = mixer.clipAction(clip);
          }
        }
        syncSkeletalAction(anim, true);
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
      loadedBaseY = root.position.y;

      // Clean dip-pen contour around the 3D character: inverted-hull outline
      // sharing each skinned mesh's skeleton and geometry.
      if (includeInkOutline && skinnedMeshes.length > 0) {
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
      rightArmBone = findFirstBone(root, RIGHT_ARM_BONE_NAMES);
      leftArmBone = findFirstBone(root, LEFT_ARM_BONE_NAMES);
      rightForeArmBone = findFirstBone(root, RIGHT_FOREARM_BONE_NAMES);
      leftForeArmBone = findFirstBone(root, LEFT_FOREARM_BONE_NAMES);
      headBone = findFirstBone(root, HEAD_BONE_NAMES);
      chestBone = findFirstBone(root, CHEST_BONE_NAMES);
      const socialController = figurineSocialControllers.get(group);
      if (socialController) {
        if (rightArmBone && rightForeArmBone && rightHandBone) {
          socialController.armRight = {
            upper: rightArmBone,
            fore: rightForeArmBone,
            hand: rightHandBone,
            upperState: {
              bone: rightArmBone,
              base: new THREE.Quaternion(),
              applied: false,
            },
            foreState: {
              bone: rightForeArmBone,
              base: new THREE.Quaternion(),
              applied: false,
            },
          };
        }
        if (leftArmBone && leftForeArmBone && leftHandBone) {
          socialController.armLeft = {
            upper: leftArmBone,
            fore: leftForeArmBone,
            hand: leftHandBone,
            upperState: {
              bone: leftArmBone,
              base: new THREE.Quaternion(),
              applied: false,
            },
            foreState: {
              bone: leftForeArmBone,
              base: new THREE.Quaternion(),
              applied: false,
            },
          };
        }
      }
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
              base: bone.quaternion.clone(),
              last: bone.quaternion.clone(),
            }
          : null;
      headMicro = makeMicroBone(headBone);
      earLeftMicro = makeMicroBone(earLeftBone);
      earRightMicro = makeMicroBone(earRightBone);
      rightArmMicro = makeMicroBone(rightArmBone);
      leftArmMicro = makeMicroBone(leftArmBone);
      leftFootBone =
        root.getObjectByName("mixamorig:LeftToeBase") ??
        root.getObjectByName("mixamorigLeftToeBase") ??
        root.getObjectByName("mixamorig:LeftFoot") ??
        root.getObjectByName("mixamorigLeftFoot") ??
        null;
      rightFootBone =
        root.getObjectByName("mixamorig:RightToeBase") ??
        root.getObjectByName("mixamorigRightToeBase") ??
        root.getObjectByName("mixamorig:RightFoot") ??
        root.getObjectByName("mixamorigRightFoot") ??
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
  const contactResult = { bodyOffset: 0, planted: false };

  const PROP_GROUND_HEIGHT: Record<CritterPropKind, number> = {
    none: 0,
    basket: 0.05,
    lantern: 0.055,
    timber: 0.034,
  };
  const PROP_GROUND_X = 0.18;
  const PROP_GROUND_Z = 0.16;
  const SOLE_CLEARANCE = 0.028;
  const PROP_ARC_HEIGHT = 0.11;

  /** Places the carried prop along its ground -> hand -> hoisted arc. */
  const placePropAnchor = (
    handX: number,
    handY: number,
    handZ: number,
    baseYaw: number
  ): void => {
    const blend = workshopFrame.propGroundBlend;
    const groundY = PROP_GROUND_HEIGHT[prop] - bodyPivot.position.y;
    const arc = workshopFrame.propArc * PROP_ARC_HEIGHT;
    const x = PROP_GROUND_X + (handX - PROP_GROUND_X) * blend;
    const y =
      groundY +
      (handY - groundY) * blend +
      arc +
      workshopFrame.propHoist;
    const z = PROP_GROUND_Z + (handZ - PROP_GROUND_Z) * blend;
    propAnchor.position.set(x, y, z);
    propAnchor.rotation.set(
      workshopFrame.propTilt,
      baseYaw * blend,
      -workshopFrame.propTilt * 0.45
    );
  };

  const applyMicroBoneDelta = (
    state: MicroBoneState | null,
    x: number,
    y: number,
    z: number
  ): void => {
    if (!state) return;
    // Bones animated by the active clip are rewritten by the mixer each frame.
    // If the mixer left this bone untouched (including while paused), restore
    // the clean pose from before our last additive delta — not the bind pose,
    // so pausing freezes the current clip pose instead of snapping to rest.
    if (state.bone.quaternion.equals(state.last)) {
      state.bone.quaternion.copy(state.base);
    }
    state.base.copy(state.bone.quaternion);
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
      if (next !== prop) {
        // Switching props restarts the ground-to-hand lift arc (None hides).
        propLiftTransition = 0;
      }
      prop = next;
      syncPropVisibility();
    },
    setAccessory(next: CritterAccessoryKind) {
      accessory = next;
      syncAccessoryVisibility();
    },
    setWorkshop(next: Partial<CritterWorkshopControls>) {
      normalizeCritterWorkshopControls(next, workshopControls);
    },
    getWorkshop() {
      return workshopControls;
    },
    setGesture(gesture: CritterGesture, progress?: number) {
      currentGesture = gesture;
      gestureProgress =
        typeof progress === "number" && Number.isFinite(progress)
          ? Math.min(1, Math.max(0, progress))
          : null;
    },
    getGesture() {
      return currentGesture;
    },
    update(elapsed: number, dt: number, duskFactor: number) {
      const socialController = figurineSocialControllers.get(group);
      if (socialController) restoreSocialIk(socialController);
      const stepDt = Number.isFinite(dt)
        ? Math.min(Math.max(dt, 0), 0.1)
        : 0;
      const effectiveSpeed = workshopControls.playing
        ? workshopControls.speed
        : 0;
      const animDt = stepDt * effectiveSpeed;
      microTime += animDt;
      gestureClock += animDt;
      evaluateCritterMicro(anim, microTime, microState);
      evaluateLocomotionWorkshop(
        workshopControls,
        anim === "walk" || anim === "carry" || anim === "celebrate",
        microTime * 6,
        0,
        workshopFrame
      );
      evaluateGaze(workshopControls, 1, workshopFrame);
      if (prop !== "none") {
        // Heavier loads take slightly longer to swing from the ground to hand.
        const liftRate = 2.2 - workshopControls.weight * 0.9;
        propLiftTransition = Math.min(
          1,
          propLiftTransition + animDt * liftRate
        );
      } else {
        propLiftTransition = 0;
      }
      evaluatePropLift(
        propLiftTransition,
        workshopControls.propLift,
        workshopFrame,
        workshopControls.weight
      );
      const autoProgress =
        gestureProgress ?? 0.5 + 0.5 * Math.sin(gestureClock * 1.55);
      evaluateCritterGesture(
        // The harvest clip already carries its own bending/digging
        // performance; skip additive gesture beats that would fight it.
        anim === "harvest" ? "none" : currentGesture,
        autoProgress,
        gestureClock,
        gesturePose
      );

      if (mixer && activeAction) {
        if (effectiveSpeed > 0) mixer.update(animDt);
        bodyPivot.position.set(0, 0, 0);
        bodyPivot.scale.set(1, 1, 1);
        bodyPivot.rotation.set(0, 0, 0);

        // Secondary micro motion plus workshop weight/gesture/gaze pose
        // layers, all layered additively over the skeletal clip.
        bodyPivot.position.x = microState.weightShift;
        bodyPivot.position.y =
          microState.bob +
          gesturePose.bob +
          workshopFrame.weightDip +
          workshopFrame.liftBodyDip;
        const squashY =
          microState.breathe * 0.014 +
          gesturePose.squash -
          workshopFrame.counterSquash * 0.5;
        const squashXZ =
          -Math.abs(microState.breathe) * 0.006 -
          gesturePose.squash * 0.35 +
          workshopFrame.counterSquash * 0.35;
        bodyPivot.scale.set(1 + squashXZ, 1 + squashY, 1 + squashXZ);
        bodyPivot.rotation.set(
          microState.nod * 0.6 +
            gesturePose.pitch +
            workshopFrame.lean * 0.55,
          gesturePose.lean * 0.35 + workshopFrame.gazeYaw * 0.12,
          microState.sway * 0.018 + gesturePose.roll
        );
        applyMicroBoneDelta(
          headMicro,
          microState.nod * 0.5 +
            gesturePose.headPitch +
            workshopFrame.gazePitch,
          gesturePose.headYaw +
            workshopFrame.gazeYaw * 0.95 +
            microState.lookYaw,
          microState.sway * 0.01 +
            gesturePose.headRoll +
            workshopFrame.gazeYaw * 0.08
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
        applyMicroBoneDelta(
          rightArmMicro,
          -gesturePose.armLift * 0.5,
          0,
          -gesturePose.armSpread * 0.35
        );
        applyMicroBoneDelta(
          leftArmMicro,
          -gesturePose.armLift * 0.5,
          0,
          gesturePose.armSpread * 0.35
        );

        if (loadedScene) {
          loadedScene.position.y = loadedBaseY;
          group.updateMatrixWorld(true);

          // Keep the lowest foot planted flush on the ground across clips,
          // gestures and weighted body dips.
          if (leftFootBone || rightFootBone) {
            let lowestFootY = Number.POSITIVE_INFINITY;
            if (leftFootBone) {
              leftFootBone.getWorldPosition(tmpFootL);
              group.worldToLocal(tmpFootL);
              lowestFootY = Math.min(lowestFootY, tmpFootL.y);
            }
            if (rightFootBone) {
              rightFootBone.getWorldPosition(tmpFootR);
              group.worldToLocal(tmpFootR);
              lowestFootY = Math.min(lowestFootY, tmpFootR.y);
            }
            const contact = computeFootContactInto(
              lowestFootY,
              SOLE_CLEARANCE,
              workshopControls.contact,
              contactResult
            );
            bodyPivot.position.y += contact.bodyOffset;
            workshopFrame.contactOffset = contact.bodyOffset;
            bodyPivot.updateMatrixWorld(true);
          }

          // Paired social holds solve both arms to their chest/waist grip
          // targets after the clip, micro motion and foot contact settle.
          if (
            socialController &&
            (socialController.hasLeft || socialController.hasRight)
          ) {
            group.updateMatrixWorld(true);
            applySocialIk(socialController);
          }

          // Position carried props on their ground -> hand -> hoist arc:
          // timber cradles across BOTH hands; basket/lantern hang from the
          // right hand. Hand contact is re-solved every frame from the bones.
          if (prop !== "none") {
            let handX = 0.16;
            let handY = 0.34;
            let handZ = 0.14;
            let baseYaw = 0;
            if (prop === "timber" && rightHandBone && leftHandBone) {
              rightHandBone.getWorldPosition(tmpHandR);
              leftHandBone.getWorldPosition(tmpHandL);
              bodyPivot.worldToLocal(tmpHandR);
              bodyPivot.worldToLocal(tmpHandL);
              handX = (tmpHandR.x + tmpHandL.x) * 0.5;
              handY = (tmpHandR.y + tmpHandL.y) * 0.5 + 0.025;
              handZ = (tmpHandR.z + tmpHandL.z) * 0.5 + 0.035;
              baseYaw = Math.atan2(
                tmpHandL.z - tmpHandR.z,
                tmpHandL.x - tmpHandR.x
              );
            } else if (rightHandBone) {
              rightHandBone.getWorldPosition(tmpHandR);
              bodyPivot.worldToLocal(tmpHandR);
              handX = tmpHandR.x;
              handY = tmpHandR.y - 0.06;
              handZ = tmpHandR.z + 0.03;
            }
            placePropAnchor(handX, handY, handZ, baseYaw);
          }

          // Sync head & chest accessories to their respective bones.
          bodyPivot.getWorldQuaternion(tmpPivotQuat).invert();
          if (headBone) {
            headBone.getWorldPosition(tmpBonePos);
            headBone.getWorldQuaternion(tmpBoneQuat);
            bodyPivot.worldToLocal(tmpBonePos);
            headAccessoryAnchor.position.copy(tmpBonePos);
            headAccessoryAnchor.quaternion
              .copy(tmpPivotQuat)
              .multiply(tmpBoneQuat);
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
        }
      } else {
        // Stationary fallback anims run on the accumulated micro clock so
        // idle breathing/twitching never freezes between navigations.
        const fallbackTime = microTime;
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
          ry =
            Math.sin(fallbackTime * 0.65) * 0.05 +
            Math.sin(fallbackTime * 0.37) * 0.11;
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
        } else if (anim === "harvest") {
          const dig = Math.abs(Math.sin(fallbackTime * 2.4));
          y = -0.035 * dig;
          rx = 0.16 + dig * 0.22;
          ry = Math.sin(fallbackTime * 0.8) * 0.08;
          rz = Math.sin(fallbackTime * 2.4) * 0.045;
          sy = 1 - dig * 0.05;
          sx = 1 + dig * 0.028;
          sz = 1 + dig * 0.028;
        }

        const totalY =
          y +
          gesturePose.bob +
          workshopFrame.weightDip +
          workshopFrame.liftBodyDip;
        bodyPivot.position.y = totalY;
        bodyPivot.scale.set(
          sx *
            (1 -
              Math.abs(gesturePose.squash) * 0.35 -
              workshopFrame.counterSquash * 0.35),
          sy * (1 + gesturePose.squash - workshopFrame.counterSquash * 0.5),
          sz *
            (1 -
              Math.abs(gesturePose.squash) * 0.35 -
              workshopFrame.counterSquash * 0.35)
        );
        bodyPivot.rotation.set(
          rx +
            gesturePose.pitch +
            gesturePose.headPitch * 0.45 +
            workshopFrame.gazePitch * 0.5 +
            workshopFrame.lean * 0.55,
          ry +
            gesturePose.lean * 0.35 +
            gesturePose.headYaw * 0.5 +
            workshopFrame.gazeYaw * 0.3,
          rz + gesturePose.roll + gesturePose.headRoll * 0.4
        );
        if (
          socialController &&
          (socialController.hasLeft || socialController.hasRight)
        ) {
          group.updateMatrixWorld(true);
          applySocialIk(socialController);
        }
        if (prop !== "none") {
          placePropAnchor(
            0.16,
            0.34 + gesturePose.armLift * 0.08,
            0.14,
            0
          );
        }
      }

      const shadowLift = bodyPivot.position.y;
      const shadowScale = Math.max(0.7, 1 - shadowLift * 1.6);
      shadowMesh.scale.setScalar(shadowScale);
      shadowMat.opacity = Math.min(
        0.28,
        Math.max(0.12, 0.28 - shadowLift * 0.9)
      );

      // Smooth dusk tinting is handled in the shared cel shader via uDusk.
      const clampedDusk = Math.max(0, Math.min(1, duskFactor));

      // Warm flickering dusk lantern glow
      const flicker = 0.9 + 0.1 * Math.sin(elapsed * 11.3);
      const lanternIntensity =
        prop === "lantern"
          ? (0.55 + clampedDusk * 1.25) * flicker
          : clampedDusk * 0.25 * flicker;
      if (lanternLight) lanternLight.intensity = lanternIntensity;
      if (lanternGlowSource) lanternGlowSource.intensity = lanternIntensity;
    },
    dispose() {
      disposed = true;
      unregisterLanternGlowSource(lanternGlowSource);
      const socialController = figurineSocialControllers.get(group);
      if (socialController) {
        socialController.hasLeft = false;
        socialController.hasRight = false;
        socialController.armLeft = null;
        socialController.armRight = null;
      }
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
