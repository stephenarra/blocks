import { cottageWear } from "./cottageWear";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  applyStorybookWatercolor,
  getVillageTexture,
} from "@/components/village/storybookShader";
import { createTexturedWatercolorMaterial } from "@/components/village/watercolor3D";

export const VILLAGE_MODEL_URLS = {
  cottage: "/models/village/cottage.glb",
  market: "/models/village/market.glb",
  mill: "/models/village/mill.glb",
  tower: "/models/village/tower.glb",
  oak: "/models/village/oak.glb",
  pine: "/models/village/pine.glb",
  boulderA: "/models/village/boulder_a.glb",
  boulderB: "/models/village/boulder_b.glb",
  boulderC: "/models/village/boulder_c.glb",
  cliffShard: "/models/village/cliff_shard.glb",
  footbridge: "/models/village/footbridge.glb",
  willowTrunk: "/models/village/willow_trunk.glb",
  willowCrown: "/models/village/willow_crown.glb",
  blossomTrunk: "/models/village/blossom_trunk.glb",
  blossomCrown: "/models/village/blossom_crown.glb",
  fisherHero: "/models/village/fisher_hero.glb",
  cottageHero: "/models/village/cottage_hero.glb",
  rabbitVillagerHero: "/models/village/rabbit_villager_hero.glb",
  badgerHero: "/models/village/badger_hero.glb",
  hedgehogHero: "/models/village/hedgehog_hero.glb",
  otterHero: "/models/village/otter_hero.glb",
  studyRockNear: "/models/village/studies/rock_near.glb",
  studyRockFar: "/models/village/studies/rock_far.glb",
  studyRockTiny: "/models/village/studies/rock_tiny.glb",
  studyWillowNear: "/models/village/studies/willow_near.glb",
  studyWillowFar: "/models/village/studies/willow_far.glb",
  studyWillowTiny: "/models/village/studies/willow_tiny.glb",
} as const;

export type VillageModelKind = keyof typeof VILLAGE_MODEL_URLS;

export interface AnimatedVillageModel {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

const loadedModels = new Map<VillageModelKind, THREE.Group>();
const loadedAnimations = new Map<VillageModelKind, THREE.AnimationClip[]>();
const pendingLoads = new Map<VillageModelKind, Promise<THREE.Group | null>>();
let sharedLoader: GLTFLoader | null = null;

const getLoader = (): GLTFLoader => {
  if (!sharedLoader) sharedLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return sharedLoader;
};

const loadVillageModel = (
  kind: VillageModelKind
): Promise<THREE.Group | null> => {
  if (typeof window === "undefined") return Promise.resolve(null);
  const cached = loadedModels.get(kind);
  if (cached) return Promise.resolve(cached);
  const inflight = pendingLoads.get(kind);
  if (inflight) return inflight;

  const promise = new Promise<THREE.Group | null>((resolve) => {
    try {
      getLoader().load(
        VILLAGE_MODEL_URLS[kind],
        (gltf) => {
          const root = gltf.scene;
          root.name = `village-glb-${kind}`;
          loadedModels.set(kind, root);
          loadedAnimations.set(kind, gltf.animations ?? []);
          pendingLoads.delete(kind);
          resolve(root);
        },
        undefined,
        () => {
          pendingLoads.delete(kind);
          resolve(null);
        }
      );
    } catch {
      pendingLoads.delete(kind);
      resolve(null);
    }
  });

  pendingLoads.set(kind, promise);
  return promise;
};

/**
 * Non-suspending GLB loader for the Blender storybook hero kit.
 * Returns null in SSR/jsdom or before the fetch resolves so callers can
 * cleanly fall back to procedural meshes without breaking tests or flashing.
 */
export function useVillageModel(kind: VillageModelKind): THREE.Group | null {
  const [model, setModel] = useState<THREE.Group | null>(
    () => loadedModels.get(kind) ?? null
  );

  useEffect(() => {
    const existing = loadedModels.get(kind);
    if (existing) {
      setModel(existing);
      return;
    }
    let cancelled = false;
    void loadVillageModel(kind).then((loaded) => {
      if (!cancelled && loaded) setModel(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [kind]);

  return model;
}

/**
 * Non-suspending GLB loader returning both the scene hierarchy and any baked
 * skeletal animation clips (`gltf.animations`) for `THREE.AnimationMixer`.
 */
export function useVillageAnimatedModel(
  kind: VillageModelKind
): AnimatedVillageModel | null {
  const scene = useVillageModel(kind);
  return useMemo(
    () =>
      scene
        ? { scene, animations: loadedAnimations.get(kind) ?? [] }
        : null,
    [scene, kind]
  );
}

/**
 * Extracts the first mesh BufferGeometry from a loaded Blender GLB group
 * (applying its node transform and ensuring vertex normals + COLOR_0 exist)
 * so it can render directly with `watercolor3D.ts` + `inkMaterial`.
 */
export function useVillageGeometry<T extends THREE.BufferGeometry | null>(
  kind: VillageModelKind,
  fallback: T
): T | THREE.BufferGeometry {
  const model = useVillageModel(kind);
  const [geo, setGeo] = useState<T | THREE.BufferGeometry>(fallback);

  useEffect(() => {
    if (!model) {
      setGeo(fallback);
      return;
    }
    let extracted: THREE.BufferGeometry | null = null;
    model.updateMatrixWorld(true);
    model.traverse((child) => {
      if (extracted) return;
      if (child instanceof THREE.Mesh && child.geometry) {
        const cloned = child.geometry.clone();
        cloned.applyMatrix4(child.matrixWorld);
        if (!cloned.getAttribute("normal")) cloned.computeVertexNormals();
        extracted = cloned;
      }
    });
    if (!extracted) {
      setGeo(fallback);
      return;
    }
    const owned: THREE.BufferGeometry = extracted;
    setGeo(owned);
    return () => {
      owned.dispose();
    };
  }, [model, fallback]);

  return geo;
}

export function useVillageRockGeometry(
  kind: "boulderA" | "boulderB" | "boulderC" | "cliffShard",
  fallback: THREE.BufferGeometry
): THREE.BufferGeometry {
  return useVillageGeometry(kind, fallback);
}

/**
 * Drop-in Image-to-3D Hero GLB pipeline (Tripo3D / Meshy / Rodin / Hunyuan3D).
 * Drop any textured `.glb` into `apps/web/public/models/village/hero/<slot>.glb`
 * and add `"<slot>"` to `apps/web/public/models/village/hero/manifest.json`.
 */
export const HERO_GLB_SLOTS = {
  hall: { url: "/models/village/hero/hall.glb", targetHeight: 2.794, yOffset: 0 },
  cottage: { url: "/models/village/hero/cottage.glb", targetHeight: 1.88, yOffset: -0.02 },
  market: { url: "/models/village/hero/market.glb", targetHeight: 1.48, yOffset: 0 },
  fisher: { url: "/models/village/hero/fisher.glb", targetHeight: 0.92, yOffset: -0.02 },
  bridge: { url: "/models/village/hero/bridge.glb", targetHeight: 0.78, yOffset: 0 },
  boulder: { url: "/models/village/hero/boulder.glb", targetHeight: 0.42, yOffset: -0.02 },
} as const;

export type HeroGLBSlot = keyof typeof HERO_GLB_SLOTS;

let heroManifestPromise: Promise<Set<string>> | null = null;
const loadedHeroGLBs = new Map<HeroGLBSlot, THREE.Group>();
const pendingHeroGLBs = new Map<HeroGLBSlot, Promise<THREE.Group | null>>();

function getHeroManifest(): Promise<Set<string>> {
  if (typeof window === "undefined") return Promise.resolve(new Set());
  if (!heroManifestPromise) {
    heroManifestPromise = fetch("/models/village/hero/manifest.json")
      .then((res) => (res.ok ? res.json() : { available: [] }))
      .then((json: { available?: unknown }) => {
        const list = Array.isArray(json?.available)
          ? json.available.filter((x): x is string => typeof x === "string")
          : [];
        return new Set(list);
      })
      .catch(() => new Set<string>());
  }
  return heroManifestPromise;
}

function loadHeroGLB(slot: HeroGLBSlot): Promise<THREE.Group | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const cached = loadedHeroGLBs.get(slot);
  if (cached) return Promise.resolve(cached);
  const inflight = pendingHeroGLBs.get(slot);
  if (inflight) return inflight;

  const promise = getHeroManifest().then((available) => {
    if (!available.has(slot)) {
      pendingHeroGLBs.delete(slot);
      return null;
    }
    return new Promise<THREE.Group | null>((resolve) => {
      try {
        getLoader().load(
          HERO_GLB_SLOTS[slot].url,
          (gltf) => {
            const root = gltf.scene;
            root.name = `hero-glb-${slot}`;
            loadedHeroGLBs.set(slot, root);
            pendingHeroGLBs.delete(slot);
            resolve(root);
          },
          undefined,
          () => {
            pendingHeroGLBs.delete(slot);
            resolve(null);
          }
        );
      } catch {
        pendingHeroGLBs.delete(slot);
        resolve(null);
      }
    });
  });

  pendingHeroGLBs.set(slot, promise);
  return promise;
}

/**
 * Loads an Image-to-3D Hero GLB if present in `hero/manifest.json`, auto-normalizes
 * its scale & grounding (`y = 0` bottom, centered X/Z), applies the unified Beatrix
 * Potter textured watercolor shader, and attaches delicate sepia ink hulls.
 */
export function useHeroGLB(
  slot: HeroGLBSlot,
  options: {
    dusk: boolean;
    inkMaterial?: THREE.Material;
    tint?: string;
    targetHeight?: number;
    enabled?: boolean;
    appearanceId?: string;
    exposure?: THREE.Vector4;
  }
): THREE.Group | null {
  const [source, setSource] = useState<THREE.Group | null>(
    () => loadedHeroGLBs.get(slot) ?? null
  );

  useEffect(() => {
    if (options.enabled === false) return;
    const existing = loadedHeroGLBs.get(slot);
    if (existing) {
      setSource(existing);
      return;
    }
    let cancelled = false;
    void loadHeroGLB(slot).then((loaded) => {
      if (!cancelled && loaded) setSource(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [slot, options.enabled]);

  const prepared = useMemo(() => {
    if (!source || options.enabled === false) return null;
    const spec = HERO_GLB_SLOTS[slot];
    const targetH = options.targetHeight ?? spec.targetHeight;

    const wrapper = new THREE.Group();
    const cloned = source.clone(true);
    wrapper.add(cloned);

    // The authored buildings and structures use game units and a footprint origin.
    // Preserve their locators even when chimneys, lamps, or approaches change size.
    const authored =
      cloned.getObjectByName("PorchCottage") ||
      cloned.getObjectByName("BellHall") ||
      cloned.getObjectByName("StoneBridge") ||
      cloned.getObjectByName("MarketStall");
    if (!authored || options.targetHeight !== undefined) {
      const box = new THREE.Box3().setFromObject(cloned);
      const height = box.max.y - box.min.y;
      const center = box.getCenter(new THREE.Vector3());
      const scale = height > 1e-4 ? targetH / height : 1;
      cloned.scale.multiplyScalar(scale);
      cloned.position.set(-center.x * scale, -box.min.y * scale + spec.yOffset, -center.z * scale);
    }

    // Collect meshes before mutating children so we never recurse into added ink hulls
    const meshes: THREE.Mesh[] = [];
    cloned.traverse((child) => {
      if (child instanceof THREE.Mesh) meshes.push(child);
    });

    const wear = slot === "cottage" && options.appearanceId && cloned.getObjectByName("PorchCottage")
      ? cottageWear(options.appearanceId) : undefined;
    const lamp = cloned.getObjectByName("Lamp")?.getWorldPosition(new THREE.Vector3());
    const front = cloned.getObjectByName("WindowFront")?.getWorldPosition(new THREE.Vector3());
    const back = cloned.getObjectByName("WindowBack")?.getWorldPosition(new THREE.Vector3());
    const near = cloned.getObjectByName("PorchCottage");
    const far = cloned.getObjectByName("PorchDistance");
    if (far) far.visible = false;
    const flame = { value: 1 };
    const polish = { value: 0 };
    const ownedMats: THREE.Material[] = [];
    for (const mesh of meshes) {
      const distant = !!far && (mesh === far || mesh.parent === far);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.raycast = ignoreRaycast;

      const wrapMat = (src: THREE.Material): THREE.Material => {
        if (src instanceof THREE.MeshStandardMaterial && src.map) {
          const { material } = createTexturedWatercolorMaterial({
            map: src.map,
            distant,
            flame,
            polish,
            exposure: options.exposure,
            wear: mesh.geometry.hasAttribute("_patina") ? wear : undefined,
            vertexColors: mesh.geometry.hasAttribute("color"),
            drawnInk: src.name === "HallInk" || src.name === "DrawnInk",
            litGlass: src.name === "LitGlass",
            thatch: src.name === "Thatch",
            lamp: lamp && mesh.worldToLocal(lamp.clone()),
            windows: front && back && src.name !== "Thatch"
              ? [mesh.worldToLocal(front.clone()), mesh.worldToLocal(back.clone())]
              : undefined,
            dusk: options.dusk,
            tint: options.tint ?? "#ffffff",
            edgeInk: 0.42,
          });
          ownedMats.push(material);
          return material;
        }
        return src;
      };

      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(wrapMat);
      } else if (mesh.material) {
        mesh.material = wrapMat(mesh.material);
      }

      // Authored Blender hero models carry their own distance-fading pen layer.
      if (
        options.inkMaterial &&
        !distant &&
        slot !== "hall" &&
        slot !== "bridge" &&
        slot !== "market"
      ) {
        const hull = new THREE.Mesh(mesh.geometry, options.inkMaterial);
        hull.raycast = ignoreRaycast;
        mesh.add(hull);
      }
    }

    if (near && far) {
      cottageViews.set(wrapper, { near, far, flame, polish, phase: wear?.phase ?? 0 });
    }
    return { group: wrapper, mats: ownedMats };
  }, [source, slot, options.enabled, options.appearanceId, options.exposure, options.dusk, options.inkMaterial, options.tint, options.targetHeight]);

  useEffect(() => {
    return () => {
      prepared?.mats.forEach((m) => m.dispose());
    };
  }, [prepared]);

  return prepared?.group ?? null;
}

export interface VillageModelStyle {
  roofHex?: string;
  wallHex?: string;
  accentHex?: string;
  foliageHex?: string;
  dusk?: boolean;
}

const ignoreRaycast: THREE.Object3D["raycast"] = () => undefined;

/**
 * Clone a loaded Blender GLB template and bind our Nano Banana watercolor
 * textures + luminous storybook shader by material slot name.
 * Caller owns the returned cloned materials and should dispose them via
 * `disposeClonedVillageModel`.
 */
export function cloneStyledVillageModel(
  template: THREE.Group,
  style: VillageModelStyle = {}
): THREE.Group {
  const clone = template.clone(true);
  const materialMap = new Map<string, THREE.MeshStandardMaterial>();
  const roofHex = style.roofHex ?? "#c65d42";
  const wallHex = style.wallHex ?? "#f4e8d2";
  const accentHex = style.accentHex ?? "#8c4a36";
  const foliageHex = style.foliageHex ?? "#ffffff";
  const dusk = style.dusk ?? false;

  const getOrCreateMat = (
    source: THREE.Material
  ): THREE.MeshStandardMaterial => {
    const name = source.name || "default";
    const existing = materialMap.get(name);
    if (existing) return existing;

    const srcStd =
      source instanceof THREE.MeshStandardMaterial ? source : undefined;
    let mat: THREE.MeshStandardMaterial;

    if (name === "mat_stucco") {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: wallHex,
          map: getVillageTexture("stucco", 1, 1) ?? undefined,
          roughness: 0.92,
          metalness: 0,
        }),
        { inkRimStrength: 0.28, pigmentPooling: 0.22, warmCoolShift: 0.28, grainStrength: 0.2, cacheKey: "glb-stucco" }
      );
    } else if (name === "mat_roof") {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: roofHex,
          map: getVillageTexture("roof", 1.8, 1.8) ?? undefined,
          roughness: 0.86,
          metalness: 0,
        }),
        { inkRimStrength: 0.34, pigmentPooling: 0.26, warmCoolShift: 0.28, grainStrength: 0.22, cacheKey: "glb-roof" }
      );
    } else if (name === "mat_stone") {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: "#e6dfd1",
          map: getVillageTexture("stone", 1.2, 1.2) ?? undefined,
          roughness: 0.92,
          metalness: 0,
        }),
        { inkRimStrength: 0.32, pigmentPooling: 0.24, warmCoolShift: 0.24, grainStrength: 0.22, cacheKey: "glb-stone" }
      );
    } else if (name === "mat_timber") {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: "#7d583a",
          roughness: 0.86,
          metalness: 0,
        }),
        { inkRimStrength: 0.3, pigmentPooling: 0.22, warmCoolShift: 0.22, grainStrength: 0.18, cacheKey: "glb-timber" }
      );
    } else if (name === "mat_door") {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: "#5c7762",
          roughness: 0.82,
          metalness: 0,
        }),
        { inkRimStrength: 0.28, pigmentPooling: 0.2, warmCoolShift: 0.22, grainStrength: 0.16, cacheKey: "glb-door" }
      );
    } else if (name === "mat_window") {
      mat = new THREE.MeshStandardMaterial({
        color: dusk ? "#ffe4a3" : "#7fa4b8",
        emissive: dusk ? "#ffb84d" : "#ffe09a",
        emissiveIntensity: dusk ? 1.45 : 0.22,
        roughness: 0.28,
        metalness: 0.05,
        toneMapped: !dusk,
      });
    } else if (name === "mat_awning_a") {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: "#f6eee0",
          roughness: 0.86,
          metalness: 0,
        }),
        { inkRimStrength: 0.22, pigmentPooling: 0.18, warmCoolShift: 0.2, grainStrength: 0.16, cacheKey: "glb-awning-a" }
      );
    } else if (name === "mat_awning_b") {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: accentHex,
          roughness: 0.86,
          metalness: 0,
        }),
        { inkRimStrength: 0.24, pigmentPooling: 0.2, warmCoolShift: 0.22, grainStrength: 0.16, cacheKey: "glb-awning-b" }
      );
    } else if (name === "mat_foliage_card") {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: foliageHex,
          map: srcStd?.map ?? undefined,
          alphaTest: 0.42,
          transparent: false,
          side: THREE.DoubleSide,
          roughness: 0.88,
          metalness: 0,
        }),
        { inkRimStrength: 0.18, pigmentPooling: 0.16, warmCoolShift: 0.26, grainStrength: 0.12, cacheKey: "glb-oak-leaf" }
      );
    } else if (name === "mat_pine_needle") {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: foliageHex === "#ffffff" ? "#789c62" : foliageHex,
          roughness: 0.9,
          metalness: 0,
        }),
        { inkRimStrength: 0.18, pigmentPooling: 0.16, warmCoolShift: 0.24, grainStrength: 0.12, cacheKey: "glb-pine" }
      );
    } else if (name === "mat_bark") {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: "#6b4f39",
          roughness: 0.92,
          metalness: 0,
        }),
        { inkRimStrength: 0.28, pigmentPooling: 0.22, warmCoolShift: 0.2, grainStrength: 0.2, cacheKey: "glb-bark" }
      );
    } else {
      mat = applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: srcStd?.color ? srcStd.color.clone() : "#d8c8b0",
          roughness: srcStd?.roughness ?? 0.88,
          metalness: 0,
        }),
        { inkRimStrength: 0.25, pigmentPooling: 0.2, warmCoolShift: 0.22, grainStrength: 0.16, cacheKey: `glb-misc-${name}` }
      );
    }

    mat.name = name;
    materialMap.set(name, mat);
    return mat;
  };

  clone.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      child.raycast = ignoreRaycast;
      if (Array.isArray(child.material)) {
        child.material = child.material.map(getOrCreateMat);
      } else if (child.material) {
        child.material = getOrCreateMat(child.material);
      }
    }
  });

  return clone;
}

export function disposeClonedVillageModel(group: THREE.Group): void {
  const disposed = new Set<THREE.Material>();
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const mats = Array.isArray(child.material)
        ? child.material
        : [child.material];
      for (const mat of mats) {
        if (mat && !disposed.has(mat)) {
          disposed.add(mat);
          mat.dispose();
        }
      }
    }
  });
}

const cottageViews = new WeakMap<THREE.Group, {
  near: THREE.Object3D;
  far: THREE.Object3D;
  flame: { value: number };
  polish: { value: number };
  phase: number;
}>();

// Leave a band between transitions so a settling camera won't toggle levels.
export function detailedCottage(widthPx: number, wasNear: boolean) {
  return widthPx >= (wasNear ? 146 : 180);
}

export function updateCottageView(
  house: THREE.Group, camera: THREE.Camera, height: number, elapsed: number, trips: number
) {
  const view = cottageViews.get(house);
  if (!view) return;
  const m = house.matrixWorld.elements;
  const eye = camera.matrixWorldInverse.elements;
  const depth = -(eye[2]*m[12] + eye[6]*m[13] + eye[10]*m[14] + eye[14]);
  const scale = Math.hypot(m[0], m[1], m[2]);
  const width = 1.03 * scale * height * camera.projectionMatrix.elements[5] / Math.max(.1,depth);
  view.near.visible = detailedCottage(width,view.near.visible);
  view.far.visible = !view.near.visible;
  if (view.near.visible) {
    view.polish.value = Math.min(1,trips/24);
    const t = elapsed + view.phase;
    view.flame.value = 1 + .072*Math.sin(4.1*t) + .036*Math.sin(9.7*t);
  } else view.flame.value = 1;
}
