import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  VILLAGE_COLOR_SPECS,
  elevationToWorldY,
  getTileAt,
  gridToWorldXZ,
  type SurfaceFinishId,
  type VillageBuilding,
  type VillageBuildingKind,
  type VillageTimeOfDay,
  type VillageWorld,
} from "@blocks/core";
import { applyPartColorJitter } from "@/components/editor/parts/colorJitter";
import { getSurfaceTexture } from "@/components/editor/parts/surfaceTextures";
import {
  applyStorybookWatercolor,
  getVillageTexture,
  type StorybookWatercolorOptions,
} from "@/components/village/storybookShader";
import {
  cloneStyledVillageModel,
  disposeClonedVillageModel,
  useVillageModel,
} from "@/components/village/VillageModelKit";
import type { VillageField } from "@/components/village/villageField";
import {
  sampleVillageWind,
  type VillageWindSample,
} from "@/components/village/villageWind";

const COTTAGE_PLINTH = 0.14;
const COTTAGE_FLOOR = 0.48;
const COTTAGE_GABLE_RISE = 0.32;
const COTTAGE_HIP_RISE = 0.3;
const COTTAGE_CONE_HEIGHT = 0.36;

const MARKET_BASE = 0.12;
const MARKET_FLOOR = 0.42;
const MARKET_HIP_RISE = 0.28;

const MILL_CAP = 0.38;

const TOWER_PARAPET = 0.08;
const TOWER_SPIRE = 0.44;
const TOWER_CUPOLA = 0.4;

const AWNING_Y = 0.46;
const AWNING_Z = 0.3;
const AWNING_DEPTH = 0.52;
const AWNING_TILT = 0.4;
const AWNING_WIDTH = 0.88;
const AWNING_STRIPES = 7;
const AWNING_FRONT_Y = AWNING_Y - Math.sin(AWNING_TILT) * AWNING_DEPTH;
const AWNING_FRONT_Z = AWNING_Z + Math.cos(AWNING_TILT) * AWNING_DEPTH;

/** Airborne stretch, then impact squash, then the underdamped rebound. */
const LANDING_DROP = 0.12;
const LANDING_SQUASH = 0.2;
const LANDING_SECONDS = 0.55;
const BURST_LIFE = 0.65;
const PUFF_COUNT = 8;

/** Calm air idles the sails; a hilltop gust spins them several times faster. */
const MILL_SPIN_CALM = 0.3;
const MILL_SPIN_GUST = 1.6;

const HIP_HALF = Math.SQRT1_2;

const STONE = "#d8ccb8";
const COBBLE = "#c9baa6";
const MILL_STONE = "#cfc4b3";
const TOWER_STONE = "#b7b1a6";
const WOOD = "#7d583a";
const WOOD_PALE = "#e4d2b4";
const BRICK = "#a15a3e";
const CREAM = "#f4e8d2";
const STUCCO = "#f4e8d2";
const DOOR_SAGE = "#5c7762";
const IVY = "#3e6b45";
const IVY_DEEP = "#2a4d34";
const BLOSSOM_CORAL = "#e07a5f";
const BLOSSOM_GOLD = "#f0b429";
const BLOSSOM_BLUSH = "#f6d7c3";

/** How far stone foundations drop below local y = 0 when a field is present. */
const FOUNDATION_SINK = 0.35;

const STORY_WASH = {
  inkRimStrength: 0.42,
  pigmentPooling: 0.34,
  warmCoolShift: 0.25,
  grainStrength: 0.22,
  cacheKey: "storybook-building",
} as const;

type StoryPaint = "stucco" | "roof" | "stone";

const STORY_PAINT_REPEAT: Record<StoryPaint, readonly [number, number]> = {
  stucco: [1, 1],
  roof: [2, 2],
  stone: [1, 1],
};

const FOLIAGE_WASH: StorybookWatercolorOptions = {
  inkRimStrength: 0.22,
  pigmentPooling: 0.2,
  warmCoolShift: 0.18,
  grainStrength: 0.16,
  cacheKey: "storybook-foliage",
};

const SMOKE_WASH = {
  inkRimStrength: 0.1,
  pigmentPooling: 0.2,
  warmCoolShift: 0.16,
  grainStrength: 0.16,
  cacheKey: "storybook-smoke",
} as const;

const SMOKE_COLORS = ["#f7f2e8", "#efe6d6", "#f4efe4", "#e6eee4"] as const;

const DUST_WASH: StorybookWatercolorOptions = {
  inkRimStrength: 0.14,
  pigmentPooling: 0.32,
  warmCoolShift: 0.2,
  grainStrength: 0.24,
  cacheKey: "storybook-dust",
};

const PUFF_CREAM = new THREE.Color("#efe5cc");
const PUFF_SAGE = new THREE.Color("#8ea868");

type BlossomMaterials = [THREE.Material, THREE.Material, THREE.Material];

const SELECTION_RADIUS: Record<VillageBuildingKind, number> = {
  town_center: 0.62,
  cottage: 0.5,
  market: 0.58,
  mill: 0.44,
  tower: 0.38,
};

/**
 * Ground contact of each hero pad (cottage plinth, market plinth,
 * mill base diameter, tower base diameter). The wash is 1.18× this.
 */
const BUILDING_FOOTPRINT: Record<VillageBuildingKind, number> = {
  town_center: 0.92,
  cottage: 0.78,
  market: 0.88,
  mill: 0.74,
  tower: 0.64,
};

const groundWashScale = (kind: VillageBuildingKind): number =>
  BUILDING_FOOTPRINT[kind] * 1.18;

/** Daytime hearth, then the existing full lantern at dusk. */
const HEARTH_DAY = 0.22;
const HEARTH_DUSK = 2.1;
const GLB_HEARTH_DUSK = 1.45;
const HEARTH_DAY_COLOR = new THREE.Color("#ffc98a");
const HEARTH_DUSK_COLOR = new THREE.Color("#ffbe5c");
const hearthScratch = new THREE.Color();
const windScratch: VillageWindSample = {
  dx: 0,
  dz: 0,
  strength: 0.42,
  gust: 0,
};
const windWorld = new THREE.Vector3();
const windQuat = new THREE.Quaternion();
const windLocal = new THREE.Vector3();
const puffDummy = new THREE.Object3D();

/**
 * Blender doors face +Y, which glTF Y-up export maps to Three.js -Z.
 * Procedural buildings face +Z, so hero meshes yaw a half turn to match.
 */
const GLB_FRONT_YAW = Math.PI;

/** Resting scale. Extra floors grow the hero mesh slightly instead of restacking it. */
const HERO_FLOOR_SCALE: Record<
  VillageBuilding["floors"],
  [number, number, number]
> = {
  1: [1, 1, 1],
  2: [1.03, 1.08, 1.03],
  3: [1.05, 1.16, 1.05],
};

/**
 * Smoke mouths in exported Three.js space (Blender +Y → -Z).
 * Cottage chimney cap sits at [0.24, 1.24, 0.16]; puffs start just above it.
 * The mill has no chimney mesh, so smoke leaves the cap shoulder, clear of MillSails.
 */
const GLB_SMOKE_AT: Partial<
  Record<VillageBuildingKind, [number, number, number]>
> = {
  town_center: [0.24, 1.45, 0.16],
  cottage: [0.24, 1.28, 0.16],
  mill: [0.06, 1.52, 0.05],
};

type HeroModels = Record<VillageBuildingKind, THREE.Group | null>;

const ignoreRaycast: THREE.Object3D["raycast"] = () => undefined;

const millBodyHeight = (floors: number): number => 0.58 + 0.36 * floors;

const towerKeepHeight = (floors: number): number => 0.75 + 0.45 * floors;

/** Measured hero-mesh tops (chimney cap, market ridge, mill cap, tower spire). */
const HERO_ROOF_TOP: Record<VillageBuildingKind, number> = {
  town_center: 1.65,
  cottage: 1.27,
  market: 0.9,
  mill: 1.6,
  tower: 2.28,
};

/** Height of the roof tip above the tile surface. Flow pips sit just above this. */
export const villageBuildingRoofPeak = (building: VillageBuilding): number => {
  let procedural: number;
  switch (building.kind) {
    case "town_center":
    case "cottage": {
      const roof =
        building.roofStyle === "hip"
          ? COTTAGE_HIP_RISE
          : building.roofStyle === "cone"
          ? COTTAGE_CONE_HEIGHT
          : COTTAGE_GABLE_RISE;
      procedural = COTTAGE_PLINTH + COTTAGE_FLOOR * building.floors + roof;
      break;
    }
    case "market":
      procedural = MARKET_BASE + MARKET_FLOOR * building.floors + MARKET_HIP_RISE;
      break;
    case "mill":
      procedural = millBodyHeight(building.floors) + MILL_CAP;
      break;
    case "tower":
      procedural =
        towerKeepHeight(building.floors) +
        TOWER_PARAPET +
        (building.floors === 3 ? TOWER_CUPOLA : TOWER_SPIRE);
      break;
  }
  const hero = HERO_ROOF_TOP[building.kind] * HERO_FLOOR_SCALE[building.floors][1];
  return Math.max(procedural, hero);
};

const hipScale = (
  halfX: number,
  rise: number,
  halfZ: number
): [number, number, number] => [halfX / HIP_HALF, rise, halfZ / HIP_HALF];

const createGableGeometry = (): THREE.ExtrudeGeometry => {
  const shape = new THREE.Shape();
  shape.moveTo(-0.42, 0);
  shape.lineTo(0.42, 0);
  shape.lineTo(0, COTTAGE_GABLE_RISE);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.8,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1,
  });
  geometry.translate(0, 0, -0.4);
  geometry.computeVertexNormals();
  return geometry;
};

const createHipGeometry = (): THREE.CylinderGeometry => {
  const geometry = new THREE.CylinderGeometry(0.16, 1, 1, 4, 1);
  geometry.rotateY(Math.PI / 4);
  geometry.translate(0, 0.5, 0);
  return geometry;
};

const createArchGeometry = (): THREE.CylinderGeometry => {
  const geometry = new THREE.CylinderGeometry(
    0.085,
    0.085,
    0.05,
    14,
    1,
    false,
    -Math.PI / 2,
    Math.PI
  );
  geometry.rotateX(-Math.PI / 2);
  return geometry;
};

interface VillageKit {
  gable: THREE.ExtrudeGeometry;
  hip: THREE.CylinderGeometry;
  arch: THREE.CylinderGeometry;
  windowFrame: THREE.BoxGeometry;
  windowGlass: THREE.BoxGeometry;
  shutter: THREE.BoxGeometry;
  door: THREE.BoxGeometry;
  doorFrame: THREE.BoxGeometry;
  knob: THREE.SphereGeometry;
  smoke: THREE.SphereGeometry;
  chimney: THREE.BoxGeometry;
  chimneyCap: THREE.BoxGeometry;
  sailSpar: THREE.BoxGeometry;
  sailCloth: THREE.BoxGeometry;
  hub: THREE.SphereGeometry;
  awningStripe: THREE.BoxGeometry;
  post: THREE.CylinderGeometry;
  crate: THREE.BoxGeometry;
  basket: THREE.SphereGeometry;
  lantern: THREE.SphereGeometry;
  lanternCap: THREE.ConeGeometry;
  cord: THREE.CylinderGeometry;
  merlon: THREE.BoxGeometry;
  timberPost: THREE.BoxGeometry;
  timberRail: THREE.BoxGeometry;
  flowerbox: THREE.BoxGeometry;
  blossom: THREE.SphereGeometry;
  ivyLeaf: THREE.SphereGeometry;
  vine: THREE.CylinderGeometry;
}

const createVillageKit = (): VillageKit => ({
  gable: createGableGeometry(),
  hip: createHipGeometry(),
  arch: createArchGeometry(),
  windowFrame: new THREE.BoxGeometry(0.15, 0.17, 0.016),
  windowGlass: new THREE.BoxGeometry(0.1, 0.12, 0.014),
  shutter: new THREE.BoxGeometry(0.034, 0.16, 0.016),
  door: new THREE.BoxGeometry(0.15, 0.28, 0.04),
  doorFrame: new THREE.BoxGeometry(0.2, 0.32, 0.022),
  knob: new THREE.SphereGeometry(0.016, 8, 8),
  smoke: new THREE.SphereGeometry(0.05, 8, 8),
  chimney: new THREE.BoxGeometry(0.12, 0.32, 0.12),
  chimneyCap: new THREE.BoxGeometry(0.16, 0.05, 0.16),
  sailSpar: new THREE.BoxGeometry(0.032, 0.42, 0.02),
  sailCloth: new THREE.BoxGeometry(0.1, 0.28, 0.012),
  hub: new THREE.SphereGeometry(0.055, 12, 10),
  awningStripe: new THREE.BoxGeometry(1, 0.03, AWNING_DEPTH),
  post: new THREE.CylinderGeometry(0.03, 0.038, 1, 7),
  crate: new THREE.BoxGeometry(0.12, 0.1, 0.1),
  basket: new THREE.SphereGeometry(0.065, 10, 8),
  lantern: new THREE.SphereGeometry(0.045, 12, 10),
  lanternCap: new THREE.ConeGeometry(0.05, 0.055, 8),
  cord: new THREE.CylinderGeometry(0.006, 0.006, 1, 4),
  merlon: new THREE.BoxGeometry(0.12, 0.14, 0.12),
  timberPost: new THREE.BoxGeometry(0.046, 1, 0.046),
  timberRail: new THREE.BoxGeometry(1, 0.042, 0.04),
  flowerbox: new THREE.BoxGeometry(0.15, 0.036, 0.048),
  blossom: new THREE.SphereGeometry(0.016, 7, 6),
  ivyLeaf: new THREE.SphereGeometry(0.038, 7, 6),
  vine: new THREE.CylinderGeometry(0.012, 0.016, 1, 5),
});

const useVillageKit = (): VillageKit => {
  const kit = useMemo(createVillageKit, []);
  useEffect(() => {
    const geometries = Object.values(kit);
    return () => {
      for (const geometry of geometries) geometry.dispose();
    };
  }, [kit]);
  return kit;
};

const useJitterMaterial = (
  hex: string,
  seed: string,
  finish: SurfaceFinishId | null,
  roughness: number,
  paint?: StoryPaint
): THREE.MeshStandardMaterial => {
  const material = useMemo(() => {
    const color = applyPartColorJitter(hex, seed);
    let map: THREE.Texture | undefined;
    if (paint) {
      const [repeatX, repeatY] = STORY_PAINT_REPEAT[paint];
      map = getVillageTexture(paint, repeatX, repeatY) ?? undefined;
    }
    if (!map && finish) map = getSurfaceTexture(finish) ?? undefined;
    return applyStorybookWatercolor(
      new THREE.MeshStandardMaterial({
        color,
        map: map ?? null,
        roughness,
        metalness: 0.02,
      }),
      STORY_WASH
    );
  }, [hex, seed, finish, roughness, paint]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

const paintGroundWash = (): THREE.CanvasTexture | null => {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.clearRect(0, 0, size, size);
  const center = size / 2;
  const wash = context.createRadialGradient(
    center,
    center * 0.98,
    size * 0.04,
    center,
    center,
    size * 0.5
  );
  wash.addColorStop(0, "rgba(255,255,255,1)");
  wash.addColorStop(0.46, "rgba(255,255,255,0.64)");
  wash.addColorStop(0.8, "rgba(255,255,255,0.2)");
  wash.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = wash;
  context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
};

const useGroundWash = (): {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
} => {
  const assets = useMemo(() => {
    const texture = paintGroundWash();
    const geometry = texture
      ? new THREE.PlaneGeometry(1, 1)
      : new THREE.CircleGeometry(0.5, 24);
    const material = new THREE.MeshBasicMaterial({
      color: "#3e3a28",
      map: texture ?? undefined,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    return { geometry, material, texture };
  }, []);
  useEffect(
    () => () => {
      assets.geometry.dispose();
      assets.material.dispose();
      assets.texture?.dispose();
    },
    [assets]
  );
  return assets;
};

/** Warm amber by day, easing up to the full lantern as dusk settles. */
const useInhabitedGlass = (
  timeOfDay: VillageTimeOfDay
): THREE.MeshStandardMaterial => {
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#ffc98a",
        emissive: "#ffb15a",
        emissiveIntensity: HEARTH_DAY,
        roughness: 0.3,
        metalness: 0.02,
      }),
    []
  );
  const level = useRef(timeOfDay === "dusk" ? 1 : 0);
  useEffect(() => () => material.dispose(), [material]);
  useLayoutEffect(() => {
    const glow = HEARTH_DAY + (HEARTH_DUSK - HEARTH_DAY) * level.current;
    material.emissiveIntensity = glow;
    hearthScratch.copy(HEARTH_DAY_COLOR).lerp(HEARTH_DUSK_COLOR, level.current);
    material.color.copy(hearthScratch);
    material.emissive.copy(hearthScratch);
  }, [material]);
  useFrame((_, dt) => {
    const target = timeOfDay === "dusk" ? 1 : 0;
    level.current = THREE.MathUtils.damp(
      level.current,
      target,
      2.4,
      Math.min(dt, 0.05)
    );
    const glow = HEARTH_DAY + (HEARTH_DUSK - HEARTH_DAY) * level.current;
    material.emissiveIntensity = glow;
    hearthScratch.copy(HEARTH_DAY_COLOR).lerp(HEARTH_DUSK_COLOR, level.current);
    material.color.copy(hearthScratch);
    material.emissive.copy(hearthScratch);
  });
  return material;
};

const useEmissiveMaterial = (intensity: number): THREE.MeshStandardMaterial => {
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#ffbe5c",
        emissive: "#ffbe5c",
        emissiveIntensity: intensity,
        roughness: 0.28,
        metalness: 0.02,
      }),
    [intensity]
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

const usePlainMaterial = (
  hex: string,
  roughness: number,
  wash: StorybookWatercolorOptions = STORY_WASH
): THREE.MeshStandardMaterial => {
  const material = useMemo(
    () =>
      applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: hex,
          roughness,
          metalness: 0.02,
        }),
        wash
      ),
    [hex, roughness, wash]
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

const floorIndexes = (floors: VillageBuilding["floors"]): number[] =>
  [0, 1, 2].slice(0, floors);

const frontWindowXs = (floor: number): number[] =>
  floor === 0 ? [-0.2, 0.2] : [-0.16, 0.16];

const hashString = (value: string): number => {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const sunkFoundation = (
  top: number,
  sink: number,
  spanX: number,
  spanZ: number
): { height: number; y: number; spanX: number; spanZ: number } => ({
  height: top + sink,
  y: (top - sink) / 2,
  spanX: sink > 0 ? spanX + 0.08 : spanX,
  spanZ: sink > 0 ? spanZ + 0.08 : spanZ,
});

const sunkStep = (sink: number): { height: number; y: number } => ({
  height: 0.04 + sink,
  y: 0.02 - sink / 2,
});

const foundationDepth = (
  field: VillageField | undefined,
  x: number,
  z: number
): number => {
  if (!field) return 0;
  let sink = FOUNDATION_SINK;
  const center = field.sampleHeight(x, z);
  const reach = 0.46;
  const samples: Array<[number, number]> = [
    [reach, 0],
    [-reach, 0],
    [0, reach],
    [0, -reach],
    [reach, reach],
    [reach, -reach],
    [-reach, reach],
    [-reach, -reach],
  ];
  for (const [dx, dz] of samples) {
    const needed = center - field.sampleHeight(x + dx, z + dz) + 0.06;
    if (needed > sink) sink = needed;
  }
  return sink > 0.7 ? 0.7 : sink;
};

interface LandingPose {
  y: number;
  sy: number;
  sxz: number;
}

const REST_POSE: LandingPose = { y: 0, sy: 1, sxz: 1 };

/**
 * Tiny-Glade landing. `t` is seconds since placement.
 * Stretch in the air, plant, squash, then `exp(-9.5 t) cos(18 t)` back to rest.
 */
const landingPose = (elapsed: number): LandingPose => {
  if (elapsed <= 0) return { y: 0.16, sy: 1.15, sxz: 0.88 };
  if (elapsed >= LANDING_SECONDS) return REST_POSE;

  if (elapsed < LANDING_DROP) {
    const u = elapsed / LANDING_DROP;
    const ease = u * u;
    return {
      y: 0.16 * (1 - ease),
      sy: 1.15 + (1 - 1.15) * ease,
      sxz: 0.88 + (1 - 0.88) * ease,
    };
  }

  if (elapsed < LANDING_SQUASH) {
    const u = (elapsed - LANDING_DROP) / (LANDING_SQUASH - LANDING_DROP);
    const ease = 1 - (1 - u) * (1 - u);
    return {
      y: 0,
      sy: 1 + (0.84 - 1) * ease,
      sxz: 1 + (1.14 - 1) * ease,
    };
  }

  const t = elapsed - LANDING_SQUASH;
  const spring = Math.exp(-9.5 * t) * Math.cos(18 * t);
  return {
    y: Math.max(0, -spring) * 0.06,
    sy: 1 + (0.84 - 1) * spring,
    sxz: 1 + (1.14 - 1) * spring,
  };
};

const applyLandingPose = (group: THREE.Group, pose: LandingPose): void => {
  group.position.y = pose.y;
  group.scale.set(pose.sxz, pose.sy, pose.sxz);
};

function PlacementSpring({
  play,
  children,
}: {
  play: boolean;
  children: ReactNode;
}) {
  const group = useRef<THREE.Group>(null);
  const elapsed = useRef(play ? 0 : LANDING_SECONDS);
  const done = useRef(!play);
  const bind = useCallback(
    (node: THREE.Group | null) => {
      group.current = node;
      if (!node) return;
      applyLandingPose(node, landingPose(play ? 0 : LANDING_SECONDS));
    },
    [play]
  );

  useFrame((_, dt) => {
    if (done.current) return;
    const node = group.current;
    if (!node) return;
    elapsed.current = Math.min(
      LANDING_SECONDS,
      elapsed.current + Math.min(dt, 0.033)
    );
    if (elapsed.current >= LANDING_SECONDS - 1e-4) {
      done.current = true;
      applyLandingPose(node, REST_POSE);
      return;
    }
    applyLandingPose(node, landingPose(elapsed.current));
  });

  return <group ref={bind}>{children}</group>;
}

const posePlacementPuffs = (mesh: THREE.InstancedMesh, age: number): void => {
  const life = Math.min(1, Math.max(0, age / BURST_LIFE));
  const shrink = (1 - life) * (1 - life);
  const material = mesh.material;
  if (material instanceof THREE.MeshStandardMaterial) {
    material.opacity = 0.8 * (1 - life);
  }
  for (let index = 0; index < PUFF_COUNT; index += 1) {
    const spread = (index / PUFF_COUNT) * Math.PI * 2;
    const radius =
      0.05 + (index % 4) * 0.012 + life * (0.56 + (index % 3) * 0.07);
    const lift = 0.02 + life * (0.12 + (index % 3) * 0.05);
    const size = (0.55 + (index % 2) * 0.22) * shrink;
    puffDummy.position.set(
      Math.cos(spread) * radius,
      lift,
      Math.sin(spread) * radius
    );
    puffDummy.rotation.set(
      age * 1.7 + index * 0.35,
      spread + age * 1.15,
      age * 0.85
    );
    puffDummy.scale.setScalar(Math.max(0, size));
    puffDummy.updateMatrix();
    mesh.setMatrixAt(index, puffDummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
};

function PlacementPuffs({ onFinished }: { onFinished: () => void }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const started = useRef<number | null>(null);
  const finished = useRef(false);
  const geometry = useMemo(() => new THREE.IcosahedronGeometry(0.08, 0), []);
  const material = useMemo(
    () =>
      applyStorybookWatercolor(
        new THREE.MeshStandardMaterial({
          color: "#ffffff",
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
          roughness: 1,
          metalness: 0,
        }),
        DUST_WASH
      ),
    []
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material]
  );

  useLayoutEffect(() => {
    const puff = mesh.current;
    if (!puff) return;
    for (let index = 0; index < PUFF_COUNT; index += 1) {
      puff.setColorAt(index, index % 2 === 0 ? PUFF_CREAM : PUFF_SAGE);
    }
    if (puff.instanceColor) puff.instanceColor.needsUpdate = true;
    posePlacementPuffs(puff, 0);
  }, []);

  useFrame(({ clock }) => {
    const puff = mesh.current;
    if (!puff || finished.current) return;
    if (started.current === null) started.current = clock.elapsedTime;
    const age = clock.elapsedTime - started.current;
    if (age >= BURST_LIFE) {
      finished.current = true;
      posePlacementPuffs(puff, BURST_LIFE);
      onFinished();
      return;
    }
    posePlacementPuffs(puff, age);
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, material, PUFF_COUNT]}
      frustumCulled={false}
      raycast={ignoreRaycast}
    />
  );
}

function PlacementBurst() {
  const [alive, setAlive] = useState(true);
  if (!alive) return null;
  return <PlacementPuffs onFinished={() => setAlive(false)} />;
}

/**
 * Buildings already in the world on the first commit settle at rest.
 * A single new id gets the landing spring and the dust burst.
 * A batch of new ids is a world load and settles. Floor changes replay the spring only.
 */
function usePlacementJuice(buildings: readonly VillageBuilding[]): {
  land: (building: VillageBuilding) => boolean;
  burst: (building: VillageBuilding) => boolean;
} {
  const seen = useRef<Map<string, number> | null>(null);
  const springKeys = useRef(new Set<string>());
  const burstIds = useRef(new Set<string>());

  if (seen.current === null) {
    const initial = new Map<string, number>();
    for (const building of buildings) initial.set(building.id, building.floors);
    seen.current = initial;
  } else {
    const known = seen.current;
    const alive = new Set<string>();
    const newcomers: VillageBuilding[] = [];
    for (const building of buildings) {
      alive.add(building.id);
      const previous = known.get(building.id);
      if (previous === undefined) newcomers.push(building);
      else if (previous !== building.floors) {
        springKeys.current.add(`${building.id}:${building.floors}`);
        known.set(building.id, building.floors);
      }
    }
    // One new id is a placement. A batch is a world load and should sit still.
    const placed = newcomers.length === 1;
    for (const building of newcomers) {
      known.set(building.id, building.floors);
      if (!placed) continue;
      springKeys.current.add(`${building.id}:${building.floors}`);
      burstIds.current.add(building.id);
    }
    for (const id of [...known.keys()]) {
      if (alive.has(id)) continue;
      known.delete(id);
      burstIds.current.delete(id);
      const prefix = `${id}:`;
      for (const key of [...springKeys.current]) {
        if (key.startsWith(prefix)) springKeys.current.delete(key);
      }
    }
  }

  return {
    land: (building) =>
      springKeys.current.has(`${building.id}:${building.floors}`),
    burst: (building) => burstIds.current.has(building.id),
  };
}

function Window({
  kit,
  position,
  rotation,
  glass,
  wood,
  accent,
  shutters = false,
}: {
  kit: VillageKit;
  position: [number, number, number];
  rotation?: [number, number, number];
  glass: THREE.Material;
  wood: THREE.Material;
  accent: THREE.Material;
  shutters?: boolean;
}) {
  return (
    <group position={position} rotation={rotation}>
      {shutters ? (
        <>
          <mesh
            geometry={kit.shutter}
            material={accent}
            position={[-0.092, 0, 0.006]}
          />
          <mesh
            geometry={kit.shutter}
            material={accent}
            position={[0.092, 0, 0.006]}
          />
        </>
      ) : null}
      <mesh
        geometry={kit.windowFrame}
        material={wood}
        position={[0, 0, -0.006]}
        castShadow
      />
      <mesh
        geometry={kit.windowGlass}
        material={glass}
        position={[0, 0, 0.016]}
      />
    </group>
  );
}

/** World breeze expressed in `anchor` local XZ, so every plume leans together. */
const readLocalWind = (anchor: THREE.Object3D, time: number): THREE.Vector3 => {
  anchor.getWorldPosition(windWorld);
  anchor.getWorldQuaternion(windQuat);
  const wind = sampleVillageWind(time, windWorld.x, windWorld.z, windScratch);
  windLocal.set(wind.dx, 0, wind.dz);
  windQuat.invert();
  windLocal.applyQuaternion(windQuat);
  return windLocal;
};

const stepMillSails = (
  sails: THREE.Object3D,
  rate: { current: number },
  time: number,
  dt: number
): void => {
  const step = Math.min(dt, 0.05);
  sails.getWorldPosition(windWorld);
  const wind = sampleVillageWind(time, windWorld.x, windWorld.z, windScratch);
  const gust = THREE.MathUtils.smoothstep(wind.strength, 0.42, 1.3);
  const target = THREE.MathUtils.lerp(MILL_SPIN_CALM, MILL_SPIN_GUST, gust);
  rate.current = THREE.MathUtils.damp(rate.current, target, 2.8, step);
  sails.rotation.z += step * rate.current;
};

function ChimneySmoke({
  kit,
  position,
}: {
  kit: VillageKit;
  position: [number, number, number];
}) {
  const meshes = useRef<Array<THREE.Mesh | null>>([null, null, null, null]);
  const materials = useMemo(
    () =>
      SMOKE_COLORS.map((color) =>
        applyStorybookWatercolor(
          new THREE.MeshStandardMaterial({
            color,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            roughness: 1,
            metalness: 0,
          }),
          SMOKE_WASH
        )
      ),
    []
  );
  useEffect(
    () => () => {
      for (const material of materials) material.dispose();
    },
    [materials]
  );

  const root = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    const anchor = root.current;
    const lean = anchor ? readLocalWind(anchor, time) : null;
    const leanX = lean?.x ?? 0;
    const leanZ = lean?.z ?? 0;
    for (let index = 0; index < materials.length; index += 1) {
      const mesh = meshes.current[index];
      const material = materials[index];
      if (!mesh || !material) continue;
      const cycle = (time * 0.2 + index / materials.length) % 1;
      const curl = cycle * Math.PI * 2 + index * 0.85;
      const radius = 0.016 + cycle * 0.078;
      const drift = cycle * 0.2;
      mesh.position.set(
        position[0] + Math.cos(curl) * radius + leanX * drift,
        position[1] + cycle * 0.68,
        position[2] + Math.sin(curl * 0.85 + 0.6) * radius + leanZ * drift
      );
      const swell = 0.48 + cycle * 1.75;
      mesh.scale.set(swell, swell * 0.78, swell);
      mesh.rotation.y = curl * 0.35;
      const fadeIn = Math.min(1, cycle / 0.14);
      const fadeOut = 1 - Math.max(0, (cycle - 0.42) / 0.58);
      material.opacity = 0.36 * fadeIn * Math.max(0, fadeOut);
    }
  });

  return (
    <group ref={root} name="ChimneySmoke">
      {materials.map((material, index) => (
        <mesh
          key={index}
          ref={(node) => {
            meshes.current[index] = node;
          }}
          geometry={kit.smoke}
          material={material}
          position={position}
          scale={0.01}
          raycast={ignoreRaycast}
        />
      ))}
    </group>
  );
}

const IVY_CORNERS: ReadonlyArray<readonly [number, number]> = [
  [0.36, 0.34],
  [0.36, -0.34],
  [-0.36, 0.34],
  [-0.36, -0.34],
];

function Flowerbox({
  kit,
  position,
  box,
  blossoms,
  seed,
}: {
  kit: VillageKit;
  position: [number, number, number];
  box: THREE.Material;
  blossoms: BlossomMaterials;
  seed: number;
}) {
  const dots: Array<[number, number, number, 0 | 1 | 2]> = [
    [-0.046, 0.03, 0.008, (seed % 3) as 0 | 1 | 2],
    [-0.016, 0.038, 0.01, ((seed + 1) % 3) as 0 | 1 | 2],
    [0.016, 0.032, 0.006, ((seed + 2) % 3) as 0 | 1 | 2],
    [0.044, 0.036, 0.01, (seed % 3) as 0 | 1 | 2],
  ];
  return (
    <group position={position}>
      <mesh geometry={kit.flowerbox} material={box} castShadow />
      {dots.map(([x, y, z, color], index) => (
        <mesh
          key={index}
          geometry={kit.blossom}
          material={blossoms[color]}
          position={[x, y, z]}
          scale={0.85 + ((seed + index) % 3) * 0.14}
          raycast={ignoreRaycast}
        />
      ))}
    </group>
  );
}

function HalfTimber({
  floors,
  wallH,
  kit,
  timber,
}: {
  floors: VillageBuilding["floors"];
  wallH: number;
  kit: VillageKit;
  timber: THREE.Material;
}) {
  const postY = COTTAGE_PLINTH + wallH / 2;
  const corners: Array<[number, number]> = [
    [0.352, 0.332],
    [0.352, -0.332],
    [-0.352, 0.332],
    [-0.352, -0.332],
  ];
  return (
    <group>
      {corners.map(([x, z]) => (
        <mesh
          key={`${x}:${z}`}
          geometry={kit.timberPost}
          material={timber}
          position={[x, postY, z]}
          scale={[1, wallH, 1]}
          castShadow
        />
      ))}
      {floorIndexes(floors).map((floor) => {
        const lintelY = COTTAGE_PLINTH + (floor + 1) * COTTAGE_FLOOR - 0.03;
        const sillY = COTTAGE_PLINTH + floor * COTTAGE_FLOOR + 0.2;
        return (
          <group key={floor}>
            <mesh
              geometry={kit.timberRail}
              material={timber}
              position={[0, lintelY, 0.352]}
              scale={[0.7, 1, 1]}
              castShadow
            />
            <mesh
              geometry={kit.timberRail}
              material={timber}
              position={[0, lintelY, -0.352]}
              scale={[0.7, 1, 1]}
            />
            <mesh
              geometry={kit.timberRail}
              material={timber}
              position={[0.372, lintelY, 0]}
              rotation={[0, Math.PI / 2, 0]}
              scale={[0.64, 1, 1]}
            />
            <mesh
              geometry={kit.timberRail}
              material={timber}
              position={[-0.372, lintelY, 0]}
              rotation={[0, Math.PI / 2, 0]}
              scale={[0.64, 1, 1]}
            />
            {frontWindowXs(floor).map((x) => (
              <mesh
                key={`sill-${x}`}
                geometry={kit.timberRail}
                material={timber}
                position={[x, sillY, 0.348]}
                scale={[0.18, 1, 1]}
                castShadow
              />
            ))}
          </group>
        );
      })}
      <mesh
        geometry={kit.timberRail}
        material={timber}
        position={[0, COTTAGE_PLINTH + 0.03, -0.352]}
        scale={[0.7, 1, 1]}
      />
      <mesh
        geometry={kit.timberRail}
        material={timber}
        position={[0.372, COTTAGE_PLINTH + 0.03, 0]}
        rotation={[0, Math.PI / 2, 0]}
        scale={[0.64, 1, 1]}
      />
      <mesh
        geometry={kit.timberRail}
        material={timber}
        position={[-0.372, COTTAGE_PLINTH + 0.03, 0]}
        rotation={[0, Math.PI / 2, 0]}
        scale={[0.64, 1, 1]}
      />
    </group>
  );
}

function IvyCluster({
  id,
  wallH,
  kit,
  leaf,
  leafDeep,
}: {
  id: string;
  wallH: number;
  kit: VillageKit;
  leaf: THREE.Material;
  leafDeep: THREE.Material;
}) {
  const hash = hashString(id);
  if (hash % 3 === 0) return null;
  const corner = IVY_CORNERS[(hash >>> 3) % 4] ?? IVY_CORNERS[0];
  if (!corner) return null;
  const [cx, cz] = corner;
  const count = 6 + (hash % 3);
  const vineH = wallH * 0.74;
  const vineY = COTTAGE_PLINTH + vineH / 2;
  return (
    <group>
      <mesh
        geometry={kit.vine}
        material={leafDeep}
        position={[cx, vineY, cz]}
        scale={[1, vineH, 1]}
        raycast={ignoreRaycast}
      />
      {Array.from({ length: count }, (_, index) => {
        const twist = ((hash >> (index + 4)) & 15) / 15;
        const t = (index + 0.35) / count;
        const y = COTTAGE_PLINTH + t * vineH;
        const side = index % 2 === 0 ? 1 : -1;
        const along = side * (0.012 + twist * 0.036);
        const outward = 0.018 + (index % 3) * 0.008;
        return (
          <mesh
            key={index}
            geometry={kit.ivyLeaf}
            material={index % 2 === 0 ? leaf : leafDeep}
            position={[
              cx + Math.sign(cx) * outward + (index % 2 === 0 ? along : 0),
              y,
              cz + Math.sign(cz) * outward + (index % 2 === 1 ? along : 0),
            ]}
            scale={[1 + twist * 0.35, 0.62, 0.42]}
            rotation={[0.25 + twist, hash + index, side * 0.35]}
            raycast={ignoreRaycast}
          />
        );
      })}
    </group>
  );
}

function FoundationSkirt({
  sink,
  material,
  shape,
}: {
  sink: number;
  material: THREE.Material;
  shape: "box" | "cylinder";
}) {
  if (sink <= 0) return null;
  const height = sink + 0.08;
  const y = (0.08 - sink) / 2;
  if (shape === "cylinder") {
    return (
      <mesh position={[0, y, 0]} material={material} receiveShadow castShadow>
        <cylinderGeometry args={[0.38, 0.48, height, 12]} />
      </mesh>
    );
  }
  return (
    <mesh position={[0, y, 0]} material={material} receiveShadow castShadow>
      <boxGeometry args={[0.58, height, 0.58]} />
    </mesh>
  );
}

function SelectionRing({ color, radius }: { color: string; radius: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const pulse = 1 + Math.sin(clock.elapsedTime * 3) * 0.04;
    mesh.scale.setScalar(pulse);
  });
  return (
    <mesh
      ref={ref}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0.03, 0]}
      raycast={ignoreRaycast}
    >
      <torusGeometry args={[radius, 0.016, 8, 32]} />
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.65}
        roughness={0.42}
      />
    </mesh>
  );
}

interface CraftProps {
  building: VillageBuilding;
  kit: VillageKit;
  glass: THREE.Material;
  beacon: THREE.Material;
  cream: THREE.Material;
  door: THREE.Material;
  ivy: THREE.Material;
  ivyDeep: THREE.Material;
  blossoms: BlossomMaterials;
  foundationSink: number;
}

function Cottage({
  building,
  kit,
  glass,
  door,
  ivy,
  ivyDeep,
  blossoms,
  foundationSink,
}: CraftProps) {
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const id = building.id;
  const wall = useJitterMaterial(STUCCO, `${id}:wall`, "plaster", 0.93, "stucco");
  const roof = useJitterMaterial(
    spec.roofHex,
    `${id}:roof`,
    "terracotta",
    0.78,
    "roof"
  );
  const stone = useJitterMaterial(STONE, `${id}:stone`, "stone", 0.9, "stone");
  const wood = useJitterMaterial(WOOD, `${id}:wood`, "wood", 0.76);
  const accent = useJitterMaterial(spec.accentHex, `${id}:accent`, null, 0.68);
  const brick = useJitterMaterial(BRICK, `${id}:brick`, "terracotta", 0.84, "stone");
  const wallH = COTTAGE_FLOOR * building.floors;
  const wallTop = COTTAGE_PLINTH + wallH;
  const chimneyY = wallTop - 0.04;
  const plinth = sunkFoundation(COTTAGE_PLINTH, foundationSink, 0.72, 0.72);
  const step = sunkStep(foundationSink);

  return (
    <group>
      <mesh
        position={[0, plinth.y, 0]}
        material={stone}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[plinth.spanX, plinth.height, plinth.spanZ]} />
      </mesh>
      <mesh
        position={[0, COTTAGE_PLINTH + wallH / 2, 0]}
        material={wall}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.66, wallH, 0.62]} />
      </mesh>
      <HalfTimber
        floors={building.floors}
        wallH={wallH}
        kit={kit}
        timber={wood}
      />
      <IvyCluster
        id={id}
        wallH={wallH}
        kit={kit}
        leaf={ivy}
        leafDeep={ivyDeep}
      />
      <mesh position={[0, step.y, 0.42]} material={stone} receiveShadow>
        <boxGeometry args={[0.24, step.height, 0.12]} />
      </mesh>
      <group position={[0, COTTAGE_PLINTH + 0.14, 0.33]}>
        <mesh geometry={kit.doorFrame} material={accent} />
        <mesh
          geometry={kit.door}
          material={door}
          position={[0, -0.01, 0.012]}
          castShadow
        />
        <mesh
          geometry={kit.knob}
          material={accent}
          position={[0.045, -0.02, 0.04]}
        />
        <mesh
          geometry={kit.windowGlass}
          material={glass}
          position={[0, 0.06, 0.034]}
          scale={[0.42, 0.42, 0.5]}
        />
      </group>
      {floorIndexes(building.floors).map((floor) => {
        const y = COTTAGE_PLINTH + floor * COTTAGE_FLOOR + 0.3;
        const frontX = frontWindowXs(floor);
        return (
          <group key={floor}>
            {frontX.map((x) => (
              <group key={`front-${x}`}>
                <Window
                  kit={kit}
                  position={[x, y, 0.31]}
                  glass={glass}
                  wood={wood}
                  accent={accent}
                  shutters
                />
                <Flowerbox
                  kit={kit}
                  position={[x, y - 0.145, 0.39]}
                  box={door}
                  blossoms={blossoms}
                  seed={hashString(`${id}:${floor}:${x}`)}
                />
              </group>
            ))}
            <Window
              kit={kit}
              position={[0.33, y, 0.05]}
              rotation={[0, Math.PI / 2, 0]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
            <Window
              kit={kit}
              position={[-0.33, y, 0.14]}
              rotation={[0, -Math.PI / 2, 0]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
          </group>
        );
      })}
      {building.roofStyle !== "cone" ? (
        <mesh position={[0, wallTop + 0.012, 0]} material={wood} castShadow>
          <boxGeometry args={[0.84, 0.03, 0.78]} />
        </mesh>
      ) : (
        <mesh position={[0, wallTop + 0.012, 0]} material={wood} castShadow>
          <cylinderGeometry args={[0.5, 0.5, 0.028, 12]} />
        </mesh>
      )}
      {building.roofStyle === "hip" ? (
        <mesh
          geometry={kit.hip}
          material={roof}
          position={[0, wallTop, 0]}
          scale={hipScale(0.48, COTTAGE_HIP_RISE, 0.44)}
          castShadow
        />
      ) : null}
      {building.roofStyle === "cone" ? (
        <mesh
          position={[0, wallTop + COTTAGE_CONE_HEIGHT / 2, 0]}
          material={roof}
          castShadow
        >
          <coneGeometry args={[0.46, COTTAGE_CONE_HEIGHT, 12]} />
        </mesh>
      ) : null}
      {building.roofStyle === "gable" ? (
        <>
          <mesh
            geometry={kit.gable}
            material={roof}
            position={[0, wallTop, 0]}
            scale={[1.05, 1, 1.05]}
            castShadow
          />
          <Window
            kit={kit}
            position={[0, wallTop + 0.15, 0.44]}
            glass={glass}
            wood={wood}
            accent={accent}
          />
        </>
      ) : null}
      <mesh
        geometry={kit.knob}
        material={accent}
        position={[
          0,
          wallTop +
            (building.roofStyle === "hip"
              ? COTTAGE_HIP_RISE
              : building.roofStyle === "cone"
              ? COTTAGE_CONE_HEIGHT
              : COTTAGE_GABLE_RISE),
          building.roofStyle === "gable" ? 0.36 : 0,
        ]}
        scale={1.35}
      />
      <mesh
        geometry={kit.chimney}
        material={brick}
        position={[-0.24, chimneyY + 0.16, -0.08]}
        castShadow
      />
      <mesh
        geometry={kit.chimneyCap}
        material={brick}
        position={[-0.24, chimneyY + 0.345, -0.08]}
      />
      <ChimneySmoke kit={kit} position={[-0.24, chimneyY + 0.4, -0.08]} />
    </group>
  );
}

function Market({
  building,
  kit,
  glass,
  cream,
  door,
  foundationSink,
}: CraftProps) {
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const id = building.id;
  const wall = useJitterMaterial(STUCCO, `${id}:wall`, "plaster", 0.93, "stucco");
  const roof = useJitterMaterial(
    spec.roofHex,
    `${id}:roof`,
    "terracotta",
    0.78,
    "roof"
  );
  const stripe = useJitterMaterial(spec.roofHex, `${id}:stripe`, null, 0.6);
  const stone = useJitterMaterial(COBBLE, `${id}:stone`, "stone", 0.92, "stone");
  const wood = useJitterMaterial(WOOD, `${id}:wood`, "wood", 0.76);
  const accent = useJitterMaterial(spec.accentHex, `${id}:accent`, null, 0.66);
  const hallH = MARKET_FLOOR * building.floors;
  const wallTop = MARKET_BASE + hallH;
  const stripeW = AWNING_WIDTH / AWNING_STRIPES;
  const base = sunkFoundation(MARKET_BASE, foundationSink, 0.82, 0.82);
  const postH = AWNING_FRONT_Y + foundationSink;
  const postY = (AWNING_FRONT_Y - foundationSink) / 2;

  return (
    <group>
      <mesh position={[0, base.y, 0]} material={stone} castShadow receiveShadow>
        <boxGeometry args={[base.spanX, base.height, base.spanZ]} />
      </mesh>
      <mesh
        position={[0, MARKET_BASE + hallH / 2, 0]}
        material={wall}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.7, hallH, 0.66]} />
      </mesh>
      <mesh position={[0, wallTop + 0.012, 0]} material={wood} castShadow>
        <boxGeometry args={[0.9, 0.03, 0.86]} />
      </mesh>
      <mesh
        geometry={kit.hip}
        material={roof}
        position={[0, wallTop, 0]}
        scale={hipScale(0.5, MARKET_HIP_RISE, 0.48)}
        castShadow
      />
      <mesh
        geometry={kit.knob}
        material={accent}
        position={[0, wallTop + MARKET_HIP_RISE, 0]}
        scale={1.4}
      />
      <group position={[0, AWNING_Y, AWNING_Z]} rotation={[AWNING_TILT, 0, 0]}>
        {Array.from({ length: AWNING_STRIPES }, (_, index) => (
          <mesh
            key={index}
            geometry={kit.awningStripe}
            material={index % 2 === 0 ? stripe : cream}
            position={[
              (index - (AWNING_STRIPES - 1) / 2) * stripeW,
              0,
              AWNING_DEPTH / 2,
            ]}
            scale={[stripeW, 1, 1]}
            castShadow
          />
        ))}
        <mesh position={[0, -0.02, AWNING_DEPTH - 0.03]} material={accent}>
          <boxGeometry args={[AWNING_WIDTH, 0.022, 0.07]} />
        </mesh>
        <mesh
          geometry={kit.cord}
          material={wood}
          position={[0, -0.07, AWNING_DEPTH * 0.58]}
          scale={[1, 0.14, 1]}
        />
        <mesh
          geometry={kit.lantern}
          material={glass}
          position={[0, -0.16, AWNING_DEPTH * 0.58]}
        />
        <mesh
          geometry={kit.lanternCap}
          material={accent}
          position={[0, -0.115, AWNING_DEPTH * 0.58]}
        />
      </group>
      {[-0.36, 0.36].map((x) => (
        <group key={x}>
          <mesh
            geometry={kit.post}
            material={wood}
            position={[x, postY, AWNING_FRONT_Z - 0.03]}
            scale={[1, postH, 1]}
            castShadow
          />
          <mesh
            geometry={kit.knob}
            material={accent}
            position={[x, AWNING_FRONT_Y + 0.01, AWNING_FRONT_Z - 0.03]}
            scale={1.15}
          />
        </group>
      ))}
      <mesh
        position={[0, AWNING_FRONT_Y - 0.02, AWNING_FRONT_Z - 0.03]}
        material={wood}
        castShadow
      >
        <boxGeometry args={[0.78, 0.035, 0.04]} />
      </mesh>
      <mesh position={[0, 0.2, 0.48]} material={wood} castShadow receiveShadow>
        <boxGeometry args={[0.62, 0.06, 0.16]} />
      </mesh>
      <mesh position={[0, 0.1, 0.48]} material={wood} castShadow>
        <boxGeometry args={[0.5, 0.14, 0.12]} />
      </mesh>
      <group position={[0, MARKET_BASE + 0.16, 0.35]}>
        <mesh geometry={kit.door} material={door} scale={[0.9, 0.8, 0.8]} />
        <mesh
          geometry={kit.knob}
          material={accent}
          position={[0.05, -0.02, 0.03]}
        />
      </group>
      {floorIndexes(building.floors).map((floor) => {
        const y = MARKET_BASE + floor * MARKET_FLOOR + 0.26;
        return (
          <group key={floor}>
            {floor > 0
              ? [-0.2, 0.2].map((x) => (
                  <Window
                    key={x}
                    kit={kit}
                    position={[x, y, 0.33]}
                    glass={glass}
                    wood={wood}
                    accent={accent}
                    shutters
                  />
                ))
              : null}
            <Window
              kit={kit}
              position={[0.35, y, 0.04]}
              rotation={[0, Math.PI / 2, 0]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
            <Window
              kit={kit}
              position={[-0.35, y, -0.04]}
              rotation={[0, -Math.PI / 2, 0]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
          </group>
        );
      })}
      <mesh
        geometry={kit.crate}
        material={wood}
        position={[-0.24, 0.05, 0.58]}
        rotation={[0, 0.4, 0]}
        castShadow
      />
      <mesh
        geometry={kit.crate}
        material={wood}
        position={[-0.08, 0.04, 0.68]}
        rotation={[0, -0.25, 0]}
        scale={0.8}
        castShadow
      />
      <mesh
        geometry={kit.basket}
        material={wood}
        position={[0.28, 0.05, 0.58]}
        scale={[1, 0.72, 1]}
        castShadow
      />
    </group>
  );
}

function Mill({ building, kit, glass, door, foundationSink }: CraftProps) {
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const id = building.id;
  const stone = useJitterMaterial(MILL_STONE, `${id}:stone`, "stone", 0.9, "stone");
  const roof = useJitterMaterial(
    spec.roofHex,
    `${id}:roof`,
    "terracotta",
    0.76,
    "roof"
  );
  const wood = useJitterMaterial(WOOD, `${id}:wood`, "wood", 0.74);
  const sail = useJitterMaterial(WOOD_PALE, `${id}:sail`, "wood", 0.7);
  const accent = useJitterMaterial(spec.accentHex, `${id}:accent`, null, 0.64);
  const brick = useJitterMaterial(BRICK, `${id}:brick`, "terracotta", 0.84, "stone");
  const sailsRef = useRef<THREE.Group>(null);
  const spinRate = useRef(0.34);
  const towerH = millBodyHeight(building.floors);
  const hubFrac = 0.57;
  const hubY = towerH * hubFrac;
  const sailZ = 0.34 - 0.1 * hubFrac + 0.045;
  const step = sunkStep(foundationSink);

  useFrame(({ clock }, dt) => {
    const sails = sailsRef.current;
    if (!sails) return;
    stepMillSails(sails, spinRate, clock.elapsedTime, dt);
  });

  return (
    <group>
      <FoundationSkirt
        sink={foundationSink}
        material={stone}
        shape="cylinder"
      />
      <mesh
        position={[0, towerH / 2, 0]}
        material={stone}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[0.24, 0.34, towerH, 12]} />
      </mesh>
      <mesh position={[0, towerH + MILL_CAP / 2, 0]} material={roof} castShadow>
        <coneGeometry args={[0.32, MILL_CAP, 12]} />
      </mesh>
      <mesh
        geometry={kit.knob}
        material={accent}
        position={[0, towerH + MILL_CAP, 0]}
        scale={1.2}
      />
      <group position={[0, 0.18, 0.31]}>
        <mesh
          geometry={kit.arch}
          material={accent}
          position={[0, 0.12, -0.012]}
          scale={[1.28, 1.28, 1]}
        />
        <mesh
          geometry={kit.door}
          material={door}
          position={[0, -0.02, 0.01]}
          castShadow
        />
        <mesh geometry={kit.arch} material={wood} position={[0, 0.12, 0.012]} />
        <mesh
          geometry={kit.knob}
          material={accent}
          position={[0.042, -0.04, 0.04]}
        />
      </group>
      <mesh position={[0, step.y, 0.4]} material={stone}>
        <boxGeometry args={[0.22, step.height, 0.1]} />
      </mesh>
      <mesh
        geometry={kit.chimney}
        material={brick}
        position={[0.2, towerH + 0.02, -0.06]}
        scale={[0.72, 0.78, 0.72]}
        castShadow
      />
      <mesh
        geometry={kit.chimneyCap}
        material={brick}
        position={[0.2, towerH + 0.17, -0.06]}
        scale={[0.72, 0.85, 0.72]}
      />
      <ChimneySmoke kit={kit} position={[0.2, towerH + 0.22, -0.06]} />
      <Window
        kit={kit}
        position={[0.27, towerH * 0.74, 0]}
        rotation={[0, Math.PI / 2, 0]}
        glass={glass}
        wood={wood}
        accent={accent}
      />
      <group ref={sailsRef} position={[0, hubY, sailZ]}>
        <mesh geometry={kit.hub} material={wood} castShadow />
        {[0, 1, 2, 3].map((blade) => (
          <group key={blade} rotation={[0, 0, (blade * Math.PI) / 2]}>
            <mesh
              geometry={kit.sailSpar}
              material={wood}
              position={[0, 0.21, 0]}
              castShadow
            />
            <mesh
              geometry={kit.sailCloth}
              material={sail}
              position={[0.07, 0.22, 0.014]}
              castShadow
            />
          </group>
        ))}
      </group>
    </group>
  );
}

function Tower({
  building,
  kit,
  glass,
  beacon,
  door,
  foundationSink,
}: CraftProps) {
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const id = building.id;
  const stone = useJitterMaterial(TOWER_STONE, `${id}:stone`, "stone", 0.9, "stone");
  const roof = useJitterMaterial(
    spec.roofHex,
    `${id}:roof`,
    "terracotta",
    0.74,
    "roof"
  );
  const wood = useJitterMaterial(WOOD, `${id}:wood`, "wood", 0.75);
  const accent = useJitterMaterial(spec.accentHex, `${id}:accent`, null, 0.62);
  const keepH = towerKeepHeight(building.floors);
  const crown = keepH + TOWER_PARAPET;
  const cupola = building.floors === 3;

  return (
    <group>
      <FoundationSkirt sink={foundationSink} material={stone} shape="box" />
      <mesh
        position={[0, keepH / 2, 0]}
        material={stone}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.46, keepH, 0.46]} />
      </mesh>
      {floorIndexes(building.floors).map((floor) => {
        const y = 0.55 + floor * 0.4;
        return (
          <group key={floor}>
            <Window
              kit={kit}
              position={[0, y, 0.23]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
            <Window
              kit={kit}
              position={[0, y, -0.23]}
              rotation={[0, Math.PI, 0]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
          </group>
        );
      })}
      <group position={[0, 0.18, 0.25]}>
        <mesh
          geometry={kit.doorFrame}
          material={accent}
          scale={[0.72, 0.78, 0.8]}
        />
        <mesh
          geometry={kit.door}
          material={door}
          position={[0, -0.01, 0.012]}
          scale={[0.68, 0.72, 0.7]}
          castShadow
        />
        <mesh
          geometry={kit.knob}
          material={accent}
          position={[0.04, -0.02, 0.03]}
          scale={0.8}
        />
      </group>
      <mesh position={[0, 0.4, 0.24]} material={accent}>
        <boxGeometry args={[0.1, 0.12, 0.02]} />
      </mesh>
      <mesh position={[0, keepH + 0.04, 0]} material={stone} castShadow>
        <boxGeometry args={[0.6, TOWER_PARAPET, 0.6]} />
      </mesh>
      <mesh position={[0, keepH + 0.09, 0]} material={wood} castShadow>
        <boxGeometry args={[0.64, 0.035, 0.64]} />
      </mesh>
      {[
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([x, z]) => (
        <mesh
          key={`${x}:${z}`}
          geometry={kit.merlon}
          material={stone}
          position={[x * 0.24, keepH + 0.13, z * 0.24]}
          castShadow
        />
      ))}
      {cupola ? (
        <group>
          {[
            [-0.12, -0.12],
            [0.12, -0.12],
            [0.12, 0.12],
            [-0.12, 0.12],
          ].map(([x, z]) => (
            <mesh
              key={`${x}:${z}`}
              geometry={kit.post}
              material={wood}
              position={[x, crown + 0.11, z]}
              scale={[0.7, 0.22, 0.7]}
              castShadow
            />
          ))}
          <mesh position={[0, crown + 0.12, 0]} material={beacon} scale={1.35}>
            <sphereGeometry args={[0.055, 14, 12]} />
          </mesh>
          <mesh
            position={[0, crown + 0.22 + 0.09, 0]}
            material={roof}
            castShadow
          >
            <coneGeometry args={[0.2, 0.18, 10]} />
          </mesh>
        </group>
      ) : (
        <group>
          <mesh
            position={[0, crown + TOWER_SPIRE / 2, 0]}
            material={roof}
            castShadow
          >
            <coneGeometry args={[0.22, TOWER_SPIRE, 10]} />
          </mesh>
          <mesh position={[0, crown + TOWER_SPIRE, 0]} material={beacon}>
            <sphereGeometry args={[0.05, 12, 10]} />
          </mesh>
          <mesh position={[0, crown + TOWER_SPIRE + 0.04, 0]} material={accent}>
            <coneGeometry args={[0.04, 0.05, 8]} />
          </mesh>
        </group>
      )}
    </group>
  );
}

function MillSailSpin({ root }: { root: THREE.Object3D }) {
  const sails = useRef<THREE.Object3D | null>(null);
  const spinRate = useRef(0.34);

  useEffect(() => {
    sails.current = root.getObjectByName("MillSails") ?? null;
    return () => {
      sails.current = null;
    };
  }, [root]);

  useFrame(({ clock }, dt) => {
    const node = sails.current ?? root.getObjectByName("MillSails") ?? null;
    sails.current = node;
    if (!node) return;
    stepMillSails(node, spinRate, clock.elapsedTime, dt);
  });

  return null;
}

const paintGlbHearth = (
  materials: THREE.MeshStandardMaterial[],
  level: number
): void => {
  const glow = THREE.MathUtils.lerp(HEARTH_DAY, GLB_HEARTH_DUSK, level);
  hearthScratch.copy(HEARTH_DAY_COLOR).lerp(HEARTH_DUSK_COLOR, level);
  for (const material of materials) {
    material.color.copy(hearthScratch);
    material.emissive.copy(hearthScratch);
    material.emissiveIntensity = glow;
    const toneMapped = level < 0.82;
    if (material.toneMapped !== toneMapped) material.toneMapped = toneMapped;
  }
};

function GlbBuilding({
  template,
  building,
  dusk,
  kit,
}: {
  template: THREE.Group;
  building: VillageBuilding;
  dusk: boolean;
  kit: VillageKit;
}) {
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const inhabited =
    building.kind === "town_center" ||
    building.kind === "cottage" ||
    building.kind === "market";
  const styleDusk = inhabited ? false : dusk;
  const cloned = useMemo(
    () =>
      cloneStyledVillageModel(template, {
        roofHex: spec.roofHex,
        wallHex: spec.wallHex,
        accentHex: spec.accentHex,
        dusk: styleDusk,
      }),
    [template, spec.roofHex, spec.wallHex, spec.accentHex, styleDusk]
  );
  const windows = useRef<THREE.MeshStandardMaterial[]>([]);
  const hearth = useRef(dusk ? 1 : 0);

  useEffect(() => () => disposeClonedVillageModel(cloned), [cloned]);
  useLayoutEffect(() => {
    const found = new Set<THREE.MeshStandardMaterial>();
    cloned.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const list = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of list) {
        if (
          material instanceof THREE.MeshStandardMaterial &&
          material.name === "mat_window"
        ) {
          found.add(material);
        }
      }
    });
    windows.current = [...found];
    if (inhabited) paintGlbHearth(windows.current, hearth.current);
  }, [cloned, inhabited]);

  useFrame((_, dt) => {
    if (!inhabited || windows.current.length === 0) return;
    const target = dusk ? 1 : 0;
    hearth.current = THREE.MathUtils.damp(
      hearth.current,
      target,
      2.4,
      Math.min(dt, 0.05)
    );
    paintGlbHearth(windows.current, hearth.current);
  });

  const smoke = GLB_SMOKE_AT[building.kind];

  return (
    <group rotation={[0, GLB_FRONT_YAW, 0]} scale={HERO_FLOOR_SCALE[building.floors]}>
      <primitive object={cloned} />
      {building.kind === "mill" ? <MillSailSpin root={cloned} /> : null}
      {smoke ? <ChimneySmoke kit={kit} position={smoke} /> : null}
    </group>
  );
}

function BuildingAnchor({
  building,
  world,
  field,
  selected,
  timeOfDay,
  models,
  kit,
  glass,
  beacon,
  cream,
  door,
  ivy,
  ivyDeep,
  blossoms,
  washGeometry,
  washMaterial,
  hearth,
  land,
  burst,
}: {
  building: VillageBuilding;
  world: VillageWorld;
  field?: VillageField;
  selected: boolean;
  timeOfDay: VillageTimeOfDay;
  models: HeroModels;
  kit: VillageKit;
  glass: THREE.Material;
  beacon: THREE.Material;
  cream: THREE.Material;
  door: THREE.Material;
  ivy: THREE.Material;
  ivyDeep: THREE.Material;
  blossoms: BlossomMaterials;
  washGeometry: THREE.BufferGeometry;
  washMaterial: THREE.Material;
  hearth: THREE.Material;
  land: boolean;
  burst: boolean;
}) {
  const [x, z] = gridToWorldXZ(
    building.gx,
    building.gz,
    world.width,
    world.height
  );
  const baseY = field
    ? field.sampleHeight(x, z)
    : elevationToWorldY(getTileAt(world, building.gx, building.gz).elevation);
  const foundationSink = foundationDepth(field, x, z);
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const inhabited =
    building.kind === "town_center" ||
    building.kind === "cottage" ||
    building.kind === "market";
  const craft: CraftProps = {
    building,
    kit,
    glass: inhabited ? hearth : glass,
    beacon,
    cream,
    door,
    ivy,
    ivyDeep,
    blossoms,
    foundationSink,
  };

  const template = models[building.kind];
  let body: ReactNode = null;
  if (!template) {
    switch (building.kind) {
      case "town_center":
      case "cottage":
        body = <Cottage {...craft} />;
        break;
      case "market":
        body = <Market {...craft} />;
        break;
      case "mill":
        body = <Mill {...craft} />;
        break;
      case "tower":
        body = <Tower {...craft} />;
        break;
    }
  }

  return (
    <group name={building.id} position={[x, baseY, z]}>
      <PlacementSpring key={building.floors} play={land}>
        <group rotation={[0, (building.rotation * Math.PI) / 2, 0]}>
          {template ? (
            <GlbBuilding
              template={template}
              building={building}
              dusk={timeOfDay === "dusk"}
              kit={kit}
            />
          ) : (
            body
          )}
        </group>
      </PlacementSpring>
      {burst ? <PlacementBurst /> : null}
      <mesh
        geometry={washGeometry}
        material={washMaterial}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.02, 0]}
        scale={groundWashScale(building.kind)}
        raycast={ignoreRaycast}
      />
      {selected ? (
        <SelectionRing
          color={spec.accentHex}
          radius={SELECTION_RADIUS[building.kind]}
        />
      ) : null}
    </group>
  );
}

export interface VillageBuildingsProps {
  painted?:boolean;
  world: VillageWorld;
  timeOfDay: VillageTimeOfDay;
  selectedBuildingId?: string | null;
  field?: VillageField;
}

export function VillageBuildings({
  painted=false,
  world,
  timeOfDay,
  selectedBuildingId = null,
  field,
}: VillageBuildingsProps) {
  const cottageModel = useVillageModel("cottage");
  const marketModel = useVillageModel("market");
  const millModel = useVillageModel("mill");
  const towerModel = useVillageModel("tower");
  const models: HeroModels = {
    town_center: cottageModel,
    cottage: cottageModel,
    market: marketModel,
    mill: millModel,
    tower: towerModel,
  };
  const kit = useVillageKit();
  const { geometry: washGeometry, material: washMaterial } = useGroundWash();
  const hearth = useInhabitedGlass(timeOfDay);
  const glass = useEmissiveMaterial(timeOfDay === "dusk" ? 2.1 : 0.08);
  const beacon = useEmissiveMaterial(timeOfDay === "dusk" ? 2.45 : 0.72);
  const cream = usePlainMaterial(CREAM, 0.68);
  const door = usePlainMaterial(DOOR_SAGE, 0.68);
  const ivy = usePlainMaterial(IVY, 0.9, FOLIAGE_WASH);
  const ivyDeep = usePlainMaterial(IVY_DEEP, 0.92, FOLIAGE_WASH);
  const blossomCoral = usePlainMaterial(BLOSSOM_CORAL, 0.56, FOLIAGE_WASH);
  const blossomGold = usePlainMaterial(BLOSSOM_GOLD, 0.52, FOLIAGE_WASH);
  const blossomBlush = usePlainMaterial(BLOSSOM_BLUSH, 0.58, FOLIAGE_WASH);
  const blossoms: BlossomMaterials = [blossomCoral, blossomGold, blossomBlush];

  const buildings = useMemo(
    () =>
      Object.values(world.buildings).filter(b=>!painted||b.kind==="tower").sort((a, b) => a.id.localeCompare(b.id)),
    [world.buildings,painted]
  );
  const placement = usePlacementJuice(buildings);

  return (
    <group name="village-buildings">
      {buildings.map((building) => (
        <BuildingAnchor
          key={building.id}
          building={building}
          world={world}
          field={field}
          selected={building.id === selectedBuildingId}
          timeOfDay={timeOfDay}
          models={models}
          kit={kit}
          glass={glass}
          beacon={beacon}
          cream={cream}
          door={door}
          ivy={ivy}
          ivyDeep={ivyDeep}
          blossoms={blossoms}
          washGeometry={washGeometry}
          washMaterial={washMaterial}
          hearth={hearth}
          land={placement.land(building)}
          burst={placement.burst(building)}
        />
      ))}
    </group>
  );
}
