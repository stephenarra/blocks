/**
 * TRELLIS.2 + UniRig GLB critter loader for `/village` and Hero Studio.
 *
 * Dropping `rabbit.glb`, `badger.glb`, `hedgehog.glb`, or `otter.glb` into
 * `apps/web/public/models/village/critters/` upgrades the procedural hero
 * critter to a painted GLB with watercolor wash shading, relaxed T-pose
 * skeletal motion, coastal breeze ear sway, and modular prop/accessory sockets.
 * When a GLB is absent (or in headless/Node environments) the loader resolves
 * cleanly to `null` and the procedural critter remains on screen.
 */

import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

import { createWashMaterial, washUniforms } from "../paint";
import {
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
  CritterAnimState,
  CritterPropKind,
  CritterSpecies,
} from "./critterContract";

export const CRITTER_GLB_URLS: Record<CritterSpecies, string> = {
  rabbit: "/models/village/critters/rabbit.glb",
  badger: "/models/village/critters/badger.glb",
  hedgehog: "/models/village/critters/hedgehog.glb",
  otter: "/models/village/critters/otter.glb",
};

export type CritterSocketKey = "hat" | "face" | "carry" | "handR" | "back";

export interface LoadedGlbCritter {
  root: THREE.Group;
  sockets: Partial<Record<CritterSocketKey, THREE.Object3D>>;
  updatePose(
    anim: CritterAnimState,
    prop: CritterPropKind,
    elapsed: number,
    duskFactor: number,
  ): void;
  setWorkshop?(controls: Partial<CritterWorkshopControls>): void;
  getWorkshop?(): Readonly<CritterWorkshopControls>;
  setGesture?(gesture: CritterGesture, progress?: number): void;
  getGesture?(): CritterGesture;
  dispose(): void;
}

type BoneRole =
  | "hips"
  | "spine"
  | "head"
  | "earL"
  | "earR"
  | "armL"
  | "armR"
  | "legL"
  | "legR"
  | "handR";

interface BoneTrack {
  bone: THREE.Object3D;
  restQuat: THREE.Quaternion;
  baseQuat: THREE.Quaternion;
  restPos: THREE.Vector3;
}

type CritterBoneMap = Partial<Record<BoneRole, BoneTrack>>;

const TAU = Math.PI * 2;
const ARM_RELAX_ANGLE = 1.12;
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** Near-white warm/cool washes so the painted TRELLIS.2 albedo shines through. */
const WARM_TINTS = ["#fff8ee", "#fff6e9", "#fdf7f1"] as const;
const COOL_TINTS = ["#f4f8ff", "#f2f7fc", "#f5f9ff"] as const;
const DUSK_TINT = new THREE.Color("#9fb0d4");

const SOCKET_NAMES: Record<CritterSocketKey, string> = {
  hat: "socket_hat",
  face: "socket_face",
  carry: "socket_carry",
  handR: "socket_hand_r",
  back: "socket_back",
};

/** Proportional anchor points in normalized glTF space (Y up, +Z forward). */
const SOCKET_PROPORTIONS: Record<
  CritterSocketKey,
  readonly [number, number, number]
> = {
  hat: [0, 0.82, 0],
  face: [0, 0.68, 0.16],
  carry: [0, 0.42, 0.18],
  handR: [-0.2, 0.38, 0.06],
  back: [0, 0.48, -0.14],
};

const ROLE_PATTERNS: Record<BoneRole, RegExp> = {
  hips: /(?:hips|pelvis)/i,
  spine: /spine/i,
  head: /head/i,
  earL: /(?:ear.*l|l.*ear)/i,
  earR: /(?:ear.*r|r.*ear)/i,
  armL: /(?:upperarm.*l|arm.*l|shoulder.*l|left.*arm|left.*shoulder)/i,
  armR: /(?:upperarm.*r|arm.*r|shoulder.*r|right.*arm|right.*shoulder)/i,
  legL: /(?:thigh.*l|upleg.*l|upperleg.*l|leg.*l|left.*leg)/i,
  legR: /(?:thigh.*r|upleg.*r|upperleg.*r|leg.*r|right.*leg)/i,
  handR: /(?:hand.*r|r.*hand|right.*hand)/i,
};

/** Preallocated scratch objects keep `updatePose` completely allocation-free. */
const scratchEuler = new THREE.Euler();
const scratchQuat = new THREE.Quaternion();

/** Cached per-URL GLTF promise; resolves to `null` on 404/parse failure. */
const gltfCache = new Map<string, Promise<GLTF | null>>();

function isHeadless(): boolean {
  return typeof window === "undefined";
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function pickCritterTint(species: CritterSpecies, seed: number): THREE.Color {
  if (seed === 42) return new THREE.Color("#ffffff");
  let hash = Math.imul((seed | 0) ^ 0x9e3779b9, 2654435761) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 15), 2246822519) >>> 0;
  const speciesSalt = (species.charCodeAt(0) || 0) * 131;
  const mixed = (hash + speciesSalt) >>> 0;
  const pool = (mixed & 1) === 0 ? WARM_TINTS : COOL_TINTS;
  const index = (mixed >>> 1) % pool.length;
  return new THREE.Color(pool[index]!);
}

function loadCachedGltf(url: string): Promise<GLTF | null> {
  const cached = gltfCache.get(url);
  if (cached) return cached;

  const promise = new Promise<GLTF | null>((resolve) => {
    let settled = false;
    const finish = (value: GLTF | null): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const loader = new GLTFLoader();
      if (typeof loader.load === "function") {
        loader.load(
          url,
          (gltf) => finish(gltf && gltf.scene ? gltf : null),
          undefined,
          () => finish(null),
        );
      } else if (typeof loader.loadAsync === "function") {
        loader.loadAsync(url).then(
          (gltf) => finish(gltf && gltf.scene ? gltf : null),
          () => finish(null),
        );
      } else {
        finish(null);
      }
    } catch {
      finish(null);
    }
  });
  gltfCache.set(url, promise);
  return promise;
}

function convertToWashMaterials(
  root: THREE.Object3D,
  tint: THREE.Color,
  ownedMaterials: THREE.MeshStandardMaterial[],
): void {
  const sourceMaterials = new Set<THREE.Material>();

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh !== true) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh === true) {
      mesh.frustumCulled = false;
    }

    const current = mesh.material;
    const list: THREE.Material[] = Array.isArray(current)
      ? current
      : current
        ? [current]
        : [];
    for (const material of list) sourceMaterials.add(material);

    const convert = (source: THREE.Material | undefined): THREE.MeshStandardMaterial => {
      let map: THREE.Texture | null = null;
      if (source) {
        const candidate = (source as THREE.MeshStandardMaterial).map;
        if (candidate instanceof THREE.Texture) {
          map = candidate;
          map.colorSpace = THREE.SRGBColorSpace;
        }
      }
      const wash = createWashMaterial(tint, washUniforms, {
        map,
        roughness: 0.94,
        metalness: 0.01,
        wetEdgeStrength: 0.55,
        hatchStrength: 0.14,
      });
      ownedMaterials.push(wash);
      return wash;
    };

    const next = list.length > 0 ? list.map(convert) : [convert(undefined)];
    mesh.material = Array.isArray(current) ? next : next[0]!;
  });

  // The imported materials are replaced by per-instance wash materials; release
  // them without disposing textures that the preserved maps still reference.
  for (const material of sourceMaterials) material.dispose();
}

function collectBones(root: THREE.Object3D): THREE.Object3D[] {
  const bones: THREE.Object3D[] = [];
  root.traverse((object) => {
    if ((object as THREE.Bone).isBone === true) bones.push(object);
  });
  if (bones.length > 0) return bones;
  // Tolerate synthetic or rigidly imported rigs whose joints are plain nodes.
  root.traverse((object) => {
    if (object === root) return;
    if ((object as THREE.Mesh).isMesh === true) return;
    if (object.name.length > 0) bones.push(object);
  });
  return bones;
}

function discoverBoneMap(root: THREE.Object3D): CritterBoneMap {
  const bones = collectBones(root);
  const map: CritterBoneMap = {};
  const taken = new Set<THREE.Object3D>();

  const find = (patterns: RegExp[]): THREE.Object3D | null => {
    for (const pattern of patterns) {
      for (const bone of bones) {
        if (taken.has(bone)) continue;
        if (pattern.test(bone.name)) return bone;
      }
    }
    return null;
  };

  const assign = (role: BoneRole, patterns: RegExp[]): void => {
    const bone = find(patterns);
    if (!bone) return;
    taken.add(bone);
    map[role] = {
      bone,
      restQuat: bone.quaternion.clone(),
      baseQuat: bone.quaternion.clone(),
      restPos: bone.position.clone(),
    };
  };

  assign("hips", [/(?:hips|pelvis)/i, /root/i]);
  assign("spine", [/spine/i, /chest/i]);
  assign("head", [ROLE_PATTERNS.head]);
  assign("earL", [ROLE_PATTERNS.earL]);
  assign("earR", [ROLE_PATTERNS.earR]);
  assign("armL", [ROLE_PATTERNS.armL]);
  assign("armR", [ROLE_PATTERNS.armR]);
  assign("legL", [ROLE_PATTERNS.legL]);
  assign("legR", [ROLE_PATTERNS.legR]);
  assign("handR", [ROLE_PATTERNS.handR]);

  return map;
}

function relaxArmsFromTPose(bones: CritterBoneMap): void {
  const worldPos = new THREE.Vector3();
  const applyRelax = (track: BoneTrack | undefined, sign: number): void => {
    if (!track) return;
    scratchQuat.setFromAxisAngle(Z_AXIS, sign * ARM_RELAX_ANGLE);
    track.baseQuat.copy(track.restQuat).premultiply(scratchQuat);
  };

  // Determine which side of the body each arm bone rests on so both T-pose
  // orientations (left = +X or left = -X) relax downward naturally.
  if (bones.armL) {
    bones.armL.bone.getWorldPosition(worldPos);
    const leftOnPositiveX = worldPos.x >= 0;
    applyRelax(bones.armL, leftOnPositiveX ? -1 : 1);
  }
  if (bones.armR) {
    bones.armR.bone.getWorldPosition(worldPos);
    const rightOnPositiveX = worldPos.x >= 0;
    applyRelax(bones.armR, rightOnPositiveX ? 1 : -1);
  }

  for (const track of Object.values(bones)) {
    if (!track) continue;
    track.bone.quaternion.copy(track.baseQuat);
    track.bone.position.copy(track.restPos);
  }
}

function normalizeSocketName(name: string): string {
  return name.trim().toLowerCase().replace(/[\s.-]+/g, "_");
}

function buildSockets(
  root: THREE.Group,
  bones: CritterBoneMap,
  targetHeight: number,
): Partial<Record<CritterSocketKey, THREE.Object3D>> {
  const sockets: Partial<Record<CritterSocketKey, THREE.Object3D>> = {};
  const wanted = new Map<string, CritterSocketKey>();
  for (const [key, name] of Object.entries(SOCKET_NAMES) as Array<
    [CritterSocketKey, string]
  >) {
    wanted.set(name, key);
  }

  root.traverse((object) => {
    const key = wanted.get(normalizeSocketName(object.name));
    if (key && !sockets[key]) sockets[key] = object;
  });

  root.updateMatrixWorld(true);
  const worldPoint = new THREE.Vector3();
  const localPoint = new THREE.Vector3();

  const parentFor = (key: CritterSocketKey): THREE.Object3D => {
    switch (key) {
      case "hat":
      case "face":
        return bones.head?.bone ?? root;
      case "carry":
      case "back":
        return bones.spine?.bone ?? bones.hips?.bone ?? root;
      case "handR":
        return (
          bones.handR?.bone ??
          bones.armR?.bone ??
          bones.spine?.bone ??
          root
        );
    }
  };

  for (const key of Object.keys(SOCKET_NAMES) as CritterSocketKey[]) {
    if (sockets[key]) continue;
    const [px, py, pz] = SOCKET_PROPORTIONS[key];
    const parent = parentFor(key);
    const anchor = new THREE.Group();
    anchor.name = `Socket_${key === "handR" ? "Hand_R" : key[0]!.toUpperCase() + key.slice(1)}`;
    worldPoint.set(px * targetHeight, py * targetHeight, pz * targetHeight);
    parent.updateWorldMatrix(true, false);
    localPoint.copy(worldPoint);
    parent.worldToLocal(localPoint);
    anchor.position.copy(localPoint);
    parent.add(anchor);
    sockets[key] = anchor;
  }

  root.updateMatrixWorld(true);
  return sockets;
}

function poseBone(
  track: BoneTrack | null | undefined,
  rx: number,
  ry: number,
  rz: number,
): void {
  if (!track) return;
  scratchEuler.set(rx, ry, rz, "XYZ");
  scratchQuat.setFromEuler(scratchEuler);
  track.bone.quaternion.copy(scratchQuat).multiply(track.baseQuat);
}

export function loadGlbCritter(
  species: CritterSpecies,
  seed: number,
  targetHeight: number,
): Promise<LoadedGlbCritter | null> {
  if (isHeadless()) return Promise.resolve(null);
  const url = CRITTER_GLB_URLS[species];
  if (!url) return Promise.resolve(null);

  const height =
    Number.isFinite(targetHeight) && targetHeight > 0.001
      ? targetHeight
      : 0.68;

  return loadCachedGltf(url).then((gltf) => {
    if (!gltf || !gltf.scene) return null;

    let cloned: THREE.Object3D;
    try {
      cloned = SkeletonUtils.clone(gltf.scene);
    } catch {
      return null;
    }

    const root = new THREE.Group();
    root.name = `glb-critter-${species}`;
    root.add(cloned);

    const ownedMaterials: THREE.MeshStandardMaterial[] = [];
    const tint = pickCritterTint(species, seed);
    const duskTint = tint.clone().lerp(DUSK_TINT, 0.5);

    convertToWashMaterials(root, tint, ownedMaterials);

    // Normalize: uniform scale to targetHeight, feet at y = 0, centered on X/Z.
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const uniformScale = size.y > 1e-5 ? height / size.y : 1;
    root.scale.setScalar(uniformScale);
    root.position.set(
      -center.x * uniformScale,
      -bounds.min.y * uniformScale,
      -center.z * uniformScale,
    );
    root.updateMatrixWorld(true);

    const bones = discoverBoneMap(root);
    const sockets = buildSockets(root, bones, height);
    relaxArmsFromTPose(bones);

    const rootBaseX = root.position.x;
    const rootBaseY = root.position.y;
    const rootBaseZ = root.position.z;
    const breezeOffset = ((seed % 97) / 97) * TAU;
    let disposed = false;

    // Per-instance animation-workshop state (allocation-free updates).
    const workshopControls = createCritterWorkshopControls({ weight: 0 });
    const workshopFrame = createCritterWorkshopFrame();
    const gesturePose = createCritterGesturePose();
    let currentGesture: CritterGesture = "none";
    let gestureProgress: number | null = null;
    let propLiftTransition = 0;
    let animTime = 0;
    let gestureClock = 0;
    let lastElapsedInput: number | null = null;
    let lastProp: CritterPropKind = "none";

    const setWorkshop = (
      controls: Partial<CritterWorkshopControls>,
    ): void => {
      normalizeCritterWorkshopControls(controls, workshopControls);
    };
    const getWorkshop = (): Readonly<CritterWorkshopControls> =>
      workshopControls;
    const setGesture = (
      gesture: CritterGesture,
      progress?: number,
    ): void => {
      currentGesture = gesture;
      gestureProgress =
        typeof progress === "number" && Number.isFinite(progress)
          ? clamp01(progress)
          : null;
    };
    const getGesture = (): CritterGesture => currentGesture;

    const updatePose = (
      anim: CritterAnimState,
      prop: CritterPropKind,
      elapsedInput: number,
      duskFactorInput: number,
    ): void => {
      if (disposed) return;
      const elapsed = Number.isFinite(elapsedInput) ? elapsedInput : 0;
      const dusk = clamp01(
        Number.isFinite(duskFactorInput) ? duskFactorInput : 0,
      );
      const rawDt =
        lastElapsedInput === null
          ? 0
          : elapsed > lastElapsedInput
            ? elapsed - lastElapsedInput
            : elapsed < lastElapsedInput
              ? elapsed
              : 0;
      lastElapsedInput = elapsed;
      const dt = Math.min(Math.max(rawDt, 0), 0.1);
      const effectiveSpeed = workshopControls.playing
        ? workshopControls.speed
        : 0;
      const animDt = dt * effectiveSpeed;
      animTime += animDt;
      gestureClock += animDt;
      const t = animTime;
      if (prop !== lastProp) {
        propLiftTransition = 0;
        lastProp = prop;
      }
      if (prop !== "none") {
        const liftRate = 2.2 - workshopControls.weight * 0.9;
        propLiftTransition = Math.min(
          1,
          propLiftTransition + animDt * liftRate,
        );
      } else {
        propLiftTransition = 0;
      }

      // --- Animation values (all deltas pre-multiply the relaxed rest pose) --
      let hop = 0;
      let hipsX = 0;
      let hipsY = 0;
      let hipsZ = 0;
      let spineX = 0;
      let spineY = 0;
      let spineZ = 0;
      let headX = 0;
      let headY = 0;
      let headZ = 0;
      let earLX = 0;
      let earLZ = 0;
      let earRX = 0;
      let earRZ = 0;
      let armLX = 0;
      let armLY = 0;
      let armLZ = 0;
      let armRX = 0;
      let armRY = 0;
      let armRZ = 0;
      let legLX = 0;
      let legRX = 0;
      let handRX = 0;
      let handRZ = 0;
      let earTwitchL = 0;
      let earTwitchR = 0;

      if (anim === "walk") {
        const phase = t * 6;
        const stride = Math.sin(phase);
        const bounce = Math.abs(Math.sin(phase));
        const lag = phase - 0.65;
        hop = bounce * 0.014;
        hipsY = stride * 0.055;
        hipsZ = stride * 0.045;
        spineX = 0.085 + Math.sin(phase * 2) * 0.014;
        spineZ = -stride * 0.03;
        headX = -0.03 + Math.sin(phase * 2 + 0.5) * 0.03;
        headY = Math.sin(phase) * 0.04;
        headZ = -stride * 0.025;
        legLX = -stride * 0.56;
        legRX = stride * 0.56;
        armLX = stride * 0.4;
        armRX = -stride * 0.4;
        earLX = Math.sin(lag * 2) * 0.1;
        earLZ = Math.sin(lag) * 0.055;
        earRX = Math.sin(lag * 2 + 0.3) * 0.095;
        earRZ = Math.sin(lag + 0.2) * 0.05;
      } else if (anim === "carry") {
        const phase = t * 5.2;
        const stride = Math.sin(phase);
        const bounce = Math.abs(Math.sin(phase));
        hop = bounce * 0.008;
        hipsY = stride * 0.032;
        hipsZ = stride * 0.025;
        spineX = 0.055 + bounce * 0.01;
        spineZ = -stride * 0.018;
        headX = Math.sin(phase * 2 + 0.3) * 0.022;
        headY = Math.sin(phase) * 0.025;
        legLX = -stride * 0.4;
        legRX = stride * 0.4;
        earLX = Math.sin(phase * 2 - 0.5) * 0.03;
        earLZ = Math.sin(phase - 0.4) * 0.025;
        earRX = Math.sin(phase * 2 - 0.2) * 0.028;
        earRZ = Math.sin(phase - 0.1) * 0.022;

        if (prop === "lantern") {
          armLX = 0.05 - stride * 0.26;
          armRX = -0.82 + Math.sin(phase * 2) * 0.03;
          handRX = Math.sin(phase * 2) * 0.04;
        } else if (prop === "timber") {
          armLX = 0.05 - stride * 0.28;
          armRX = -1.35 + Math.sin(phase * 2) * 0.03;
          armRZ = -0.18;
        } else {
          const cradle = Math.sin(phase * 2) * 0.025;
          armLX = -1.02 + cradle;
          armRX = -1.02 - cradle;
          armLZ = 0.12;
          armRZ = -0.12;
        }
      } else if (anim === "chat") {
        const nod = Math.sin(t * 2.9) * 0.055 + Math.sin(t * 4.3 + 0.7) * 0.02;
        hop = Math.sin(t * 1.2) * 0.002;
        hipsZ = Math.sin(t * 0.9) * 0.03;
        spineX = Math.sin(t * 1.4) * 0.02;
        spineZ = Math.sin(t * 0.9) * 0.035;
        headX = nod;
        headY = Math.sin(t * 1.1) * 0.13 + Math.sin(t * 2.3 + 0.4) * 0.03;
        headZ = Math.sin(t * 1.7 + 0.5) * 0.05;
        const perk = 0.5 + 0.5 * Math.sin(t * 1.4);
        earLX = -0.04 * perk + Math.sin(t * 3.1) * 0.025;
        earLZ = -0.06 * perk + Math.sin(t * 2.2 + 0.2) * 0.02;
        earRX = -0.035 * perk + Math.sin(t * 3.4 + 0.5) * 0.02;
        earRZ = 0.08 * perk - Math.sin(t * 2.5) * 0.02;
        armLX = -0.55 + Math.sin(t * 2.6) * 0.24;
        armLZ = 0.35 + Math.sin(t * 2.1) * 0.16;
        if (prop === "lantern") {
          armRX = -0.8 + Math.sin(t * 1.5) * 0.03;
        } else if (prop === "basket") {
          armRX = -0.96 - Math.sin(t * 2.6) * 0.03;
        } else {
          armRX = 0.05 + Math.sin(t * 2 + 0.6) * 0.08;
          armRZ = -0.12 - Math.sin(t * 1.6) * 0.03;
        }
      } else if (anim === "celebrate") {
        const phase = t * 3.2;
        const hopWave = Math.max(0, Math.sin(phase));
        hop = hopWave * hopWave * 0.05;
        hipsY = Math.sin(phase * 0.5) * 0.04;
        hipsZ = Math.sin(phase) * 0.03;
        spineX = -0.04 - hopWave * hopWave * 0.03;
        spineZ = Math.sin(phase * 2) * 0.02;
        headX = -0.09 - hopWave * hopWave * 0.03 + Math.sin(phase * 2) * 0.02;
        headY = Math.sin(phase * 0.5) * 0.06;
        headZ = Math.sin(phase) * 0.06;
        legLX = hopWave * hopWave * 0.2;
        legRX = -hopWave * hopWave * 0.15;
        earLX = -0.08 + Math.sin(phase * 2) * 0.05;
        earLZ = -0.08 + Math.sin(phase) * 0.04;
        earRX = -0.06 + Math.sin(phase * 2 + 0.4) * 0.05;
        earRZ = 0.12 + Math.sin(phase + 0.3) * 0.04;
        armLX = -2.45 + Math.sin(phase) * 0.09;
        armLZ = 0.22;
        armRX = -2.45 - Math.sin(phase) * 0.09;
        armRZ = -0.22;
      } else if (anim === "harvest") {
        const phase = t * 2.6;
        const dig = Math.abs(Math.sin(phase));
        hop = -dig * 0.008;
        spineX = 0.2 + dig * 0.18;
        spineZ = Math.sin(phase * 0.5) * 0.025;
        headX = 0.14 + dig * 0.12;
        headY = Math.sin(t * 0.8) * 0.06;
        headZ = Math.sin(phase * 0.7) * 0.03;
        legLX = -0.16 - dig * 0.06;
        legRX = -0.16 - dig * 0.06;
        earLX = Math.sin(phase + 0.4) * 0.055;
        earLZ = Math.sin(phase * 0.8) * 0.035;
        earRX = Math.sin(phase + 0.9) * 0.05;
        earRZ = -Math.sin(phase * 0.8 + 0.3) * 0.032;
        armLX = -0.35 - dig * 0.32;
        armLZ = 0.16;
        armRX = -0.35 - dig * 0.32;
        armRZ = -0.16;
      } else {
        // idle / default
        const breath = Math.sin(t * 1.5) * 0.0022 + Math.sin(t * 0.65) * 0.0008;
        hop = Math.sin(t * 0.7) * 0.0014 + breath * 0.35;
        hipsZ = Math.sin(t * 0.5) * 0.012;
        spineX = Math.sin(t * 0.8) * 0.014;
        spineZ = Math.sin(t * 0.5) * 0.01;
        headX = Math.sin(t * 0.72 + 0.4) * 0.03;
        headY = Math.sin(t * 0.48) * 0.15 + Math.sin(t * 0.21 + 1.1) * 0.05;
        headZ = Math.sin(t * 0.38) * 0.022;

        earTwitchL = Math.pow(Math.max(0, Math.sin(t * 1.05 + 0.35)), 18) * 0.26;
        earTwitchR = Math.pow(Math.max(0, Math.sin(t * 0.95 + 2.45)), 18) * 0.22;
        earLX = Math.sin(t * 1.4 + 0.3) * 0.018 - earTwitchL * 0.12;
        earLZ = Math.sin(t * 1.1) * 0.015 + earTwitchL * 0.22;
        earRX = earTwitchR * 0.14;
        earRZ = -Math.sin(t * 1.2 + 0.5) * 0.016 - earTwitchR * 0.18;

        if (prop === "basket") {
          const cradle = Math.sin(t * 1.5) * 0.02;
          armLX = -1.04 + cradle;
          armRX = -1.04 - cradle;
          armLZ = 0.14;
          armRZ = -0.14;
        } else if (prop === "lantern") {
          armLX = 0.05 + Math.sin(t * 1.5) * 0.025;
          armRX = -0.74 + Math.sin(t * 1.5) * 0.03;
          handRX = Math.sin(t * 1.5) * 0.03;
        } else if (prop === "timber") {
          armRX = -1.3 + Math.sin(t * 1.5) * 0.025;
          armRZ = -0.16;
        } else {
          const sway = Math.sin(t * 1.2) * 0.03;
          armLX = 0.05 + sway;
          armRX = 0.05 - sway;
        }
      }

      // Coastal breeze through ear tips (subtle, phase-offset per seed).
      const breeze = Math.sin(t * 1.9 + breezeOffset);
      const breezeLag = Math.sin(t * 1.9 + breezeOffset + 0.85);
      const breezeRight = Math.sin(t * 1.9 + breezeOffset + 0.55);
      earLZ += breeze * 0.022;
      earLX += breezeLag * 0.01;
      earRZ += breezeRight * 0.02;
      earRX += Math.sin(t * 1.9 + breezeOffset + 1.3) * 0.009;

      // Animation-workshop overlay: blended weight/gait, additive head gaze,
      // weighted prop lift and expressive gestures.
      evaluateLocomotionWorkshop(
        workshopControls,
        anim === "walk" || anim === "carry" || anim === "celebrate",
        t * 6,
        0,
        workshopFrame,
      );
      evaluateGaze(workshopControls, 1, workshopFrame);
      evaluatePropLift(
        propLiftTransition,
        workshopControls.propLift,
        workshopFrame,
        workshopControls.weight,
      );
      const autoProgress =
        gestureProgress ?? 0.5 + 0.5 * Math.sin(gestureClock * 1.55);
      evaluateCritterGesture(
        currentGesture,
        autoProgress,
        gestureClock,
        gesturePose,
      );
      spineX += workshopFrame.lean * 0.55 + gesturePose.pitch;
      spineY += workshopFrame.gazeYaw * 0.15 + gesturePose.lean * 0.35;
      spineZ += gesturePose.roll;
      headX += workshopFrame.gazePitch + gesturePose.headPitch;
      headY += workshopFrame.gazeYaw + gesturePose.headYaw;
      headZ += gesturePose.headRoll;
      armLX -= gesturePose.armLift * 0.5;
      armRX -= gesturePose.armLift * 0.5;
      armLZ += gesturePose.armSpread * 0.35;
      armRZ -= gesturePose.armSpread * 0.35;
      hop +=
        (workshopFrame.weightDip +
          workshopFrame.liftBodyDip +
          gesturePose.bob) *
        0.5;
      if (prop !== "none") {
        // Weighted lift pulls the carrying arms slightly higher as the prop
        // arcs up, and the hoist slider adds a controlled follow-through.
        const propArmLift =
          workshopFrame.propHoist * 0.55 + workshopFrame.propArc * 0.12;
        armLX -= propArmLift;
        armRX -= propArmLift;
      }

      // Apply rotations to discovered UniRig / Mixamo / Blender bones.
      poseBone(bones.hips, 0, hipsY, hipsZ);
      poseBone(bones.spine, spineX, spineY, spineZ);
      poseBone(bones.head, headX, headY, headZ);
      poseBone(bones.earL, earLX, 0, earLZ);
      poseBone(bones.earR, earRX, 0, earRZ);
      poseBone(bones.armL, armLX, armLY, armLZ);
      poseBone(bones.armR, armRX, armRY, armRZ);
      poseBone(bones.legL, legLX, 0, 0);
      poseBone(bones.legR, legRX, 0, 0);
      poseBone(bones.handR, handRX, 0, handRZ);

      // Whole-body vertical bounce/hop in normalized world units.
      root.position.set(rootBaseX, rootBaseY + hop, rootBaseZ);

      // Gentle cool dusk wash over the painted albedo.
      for (const material of ownedMaterials) {
        material.color.copy(tint).lerp(duskTint, dusk);
      }
    };

    const dispose = (): void => {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      const geometries = new Set<THREE.BufferGeometry>();
      root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh === true && mesh.geometry) geometries.add(mesh.geometry);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
      ownedMaterials.length = 0;
      root.clear();
    };

    updatePose("idle", "none", 0, 0);

    return {
      root,
      sockets,
      updatePose,
      setWorkshop,
      getWorkshop,
      setGesture,
      getGesture,
      dispose,
    };
  });
}
