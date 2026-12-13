import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type MutableRefObject,
} from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  VILLAGE_CARDINAL_BITS,
  VILLAGE_COLOR_SPECS,
  VILLAGE_COLORS,
  deriveVillageFeatures,
  elevationToWorldY,
  getBuildingAt,
  getBuildingCombatLimits,
  getTileAt,
  gridToWorldXZ,
  isInVillageBounds,
  isPlazaTile,
  parseTileKey,
  tileKey,
  worldXZToGrid,
  type DerivedVillageFeatures,
  type VillageBuilding,
  type VillageColorId,
  type VillageShorelineFeature,
  type VillageSimState,
  type VillageTimeOfDay,
  type VillageWorld,
} from "@blocks/core";
import { applyPartColorJitter } from "@/components/editor/parts/colorJitter";
import { getSurfaceTexture } from "@/components/editor/parts/surfaceTextures";
import { villageBuildingRoofPeak } from "@/components/village/VillageBuildings";
import {
  applyStorybookWatercolor,
  getVillageTexture,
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

const FLOWER_COLORS = ["#f2d16b", "#e88c8c", "#9bbce0", "#f7f3e8"] as const;
const CREAM = "#f6f0e4";
const HEAD = "#f4e2cc";

const ignoreRaycast: THREE.Object3D["raycast"] = () => undefined;

const hash32 = (input: string): number => {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const unit = (value: number): number => (value >>> 0) / 4294967296;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const FOREST_DEEP = new THREE.Color("#4f7348");
const FOREST_SAGE = new THREE.Color("#5d8052");
const OLIVE_GOLD = new THREE.Color("#8aa65c");
const SUNLIT_CROWN = new THREE.Color("#a3b86c");
const BOAT_TINT_A = new THREE.Color("#fff6ea");
const BOAT_TINT_B = new THREE.Color("#efd0b0");
/** Sunlit olive, meadow sage, warm clover — clump pigments, not pale lawn confetti. */
const MEADOW_OLIVE = new THREE.Color("#6d8c4a");
const MEADOW_SAGE = new THREE.Color("#587842");
const MEADOW_CLOVER = new THREE.Color("#7f9b52");
const MEADOW_PIGMENTS = [MEADOW_OLIVE, MEADOW_SAGE, MEADOW_CLOVER] as const;
const REED_UMBER = new THREE.Color("#6e6246");
const REED_OLIVE = new THREE.Color("#7a6848");
const REED_BARK = new THREE.Color("#5c5340");
const REED_PIGMENTS = [REED_UMBER, REED_OLIVE, REED_BARK] as const;
const LILY_SAGE = new THREE.Color("#6e8f62");
const LILY_EMERALD = new THREE.Color("#4f7a5c");
const LILY_DEEP = new THREE.Color("#5d8a68");
const LILY_PIGMENTS = [LILY_SAGE, LILY_EMERALD, LILY_DEEP] as const;
const canopyScratch = new THREE.Color();
const shadeScratch = new THREE.Color();
const crownScratch = new THREE.Color();
const windSample: VillageWindSample = {
  dx: 0,
  dz: 0,
  strength: 0,
  gust: 0,
};

/**
 * Lean a plant with the shared afternoon breeze so crowns, meadow clumps,
 * and reeds travel with the same gust that pushes chimney smoke and mill sails.
 * `amp` is radians of lean at wind strength 1. A short phase flutter keeps
 * neighbors from locking together without breaking the rolling wave.
 */
const windLean = (
  time: number,
  x: number,
  z: number,
  phase: number,
  amp: number
): readonly [number, number] => {
  const wind = sampleVillageWind(time, x, z, windSample);
  const flutter = 0.78 + 0.22 * Math.sin(time * 1.7 + phase);
  return [wind.dx * amp * flutter, wind.dz * amp * flutter];
};

const canopyWindAmp = (kind: "pine" | "broadleaf"): number =>
  kind === "pine" ? 0.052 : 0.08;

/** Deep sage under the crown, olive-gold where the sun hits the upper clumps. */
const canopyPigment = (
  target: THREE.Color,
  seed: string,
  sun: number
): void => {
  const mix = clamp01(sun + (unit(hash32(`${seed}:mix`)) - 0.5) * 0.1);
  shadeScratch
    .copy(FOREST_DEEP)
    .lerp(FOREST_SAGE, unit(hash32(`${seed}:shade`)));
  crownScratch
    .copy(OLIVE_GOLD)
    .lerp(SUNLIT_CROWN, unit(hash32(`${seed}:crown`)));
  target.copy(shadeScratch).lerp(crownScratch, mix);
};

/** Path pads and bridge ends share this lift; crowns peak higher. See bridge meshes. */
const PATH_SURFACE = 0.056;
const BRIDGE_CROWN = 0.14;
const BRIDGE_HALF_SPAN = 0.64;
const GENTLE_BOB = 0.05;
const WATER_SURFACE_Y = 0.04;
const VILLAGER_LANE_OFFSET = 0.12;
/** Wooden handcart wheel. Spin is distance traveled divided by this radius. */
const CART_WHEEL_RADIUS = 0.05;
const CART_AHEAD_Z = 0.3;
const CART_BED_Y = 0.078;
/** Load sits on the bed top, then jostles a little over the cobbles. */
const CART_CARGO_Y = 0.118;
/** About two fifths of cargo-bearing villagers push a cart. Stable per id. */
const CART_SHARE = 0.4;
const CHARM_LIFE = 0.9;
const CHARM_RISE = 0.32;

const villagerLaneXZ = (agent: Pick<LifeAgent, "id" | "worldX" | "worldZ" | "heading">): [number, number] => {
  const stagger = ((hash32(agent.id) % 5) - 2) * 0.012;
  const offset = VILLAGER_LANE_OFFSET + stagger;
  return [
    agent.worldX - Math.cos(agent.heading) * offset,
    agent.worldZ + Math.sin(agent.heading) * offset,
  ];
};

const SHORE_DIRS = [
  { bit: VILLAGE_CARDINAL_BITS.N, dx: 0, dz: -1 },
  { bit: VILLAGE_CARDINAL_BITS.E, dx: 1, dz: 0 },
  { bit: VILLAGE_CARDINAL_BITS.S, dx: 0, dz: 1 },
  { bit: VILLAGE_CARDINAL_BITS.W, dx: -1, dz: 0 },
] as const;

const scratch = new THREE.Object3D();
const scratchInner = new THREE.Object3D();
const scratchPart = new THREE.Object3D();
const scratchMatrix = new THREE.Matrix4();
const composed = new THREE.Matrix4();

interface LifeKit {
  trunk: THREE.CylinderGeometry;
  cone: THREE.ConeGeometry;
  sphere: THREE.SphereGeometry;
  stem: THREE.CylinderGeometry;
  blossom: THREE.SphereGeometry;
  shadow: THREE.CircleGeometry;
  leg: THREE.CylinderGeometry;
  cloak: THREE.CapsuleGeometry;
  head: THREE.SphereGeometry;
  eye: THREE.SphereGeometry;
  pip: THREE.SphereGeometry;
  pipRing: THREE.TorusGeometry;
  halo: THREE.RingGeometry;
  warnRing: THREE.RingGeometry;
  lantern: THREE.SphereGeometry;
  scarf: THREE.TorusGeometry;
  brim: THREE.CylinderGeometry;
  boatHull: THREE.BoxGeometry;
  boatBow: THREE.ConeGeometry;
  boatSeat: THREE.BoxGeometry;
  birdBody: THREE.SphereGeometry;
  birdWing: THREE.BoxGeometry;
  grassTuft: THREE.BufferGeometry;
  reed: THREE.BufferGeometry;
  lily: THREE.BufferGeometry;
  cartBed: THREE.BoxGeometry;
  cartRail: THREE.BoxGeometry;
  cartHandle: THREE.CylinderGeometry;
  cartWheel: THREE.CylinderGeometry;
  cartRim: THREE.CylinderGeometry;
  cartSack: THREE.SphereGeometry;
  cartPumpkin: THREE.SphereGeometry;
  cartCrate: THREE.BoxGeometry;
  cartStem: THREE.CylinderGeometry;
}

interface RibbonSpec {
  yaw: number;
  lean: number;
  curl: number;
  length: number;
  baseHalf: number;
  tipHalf: number;
  segments: number;
}

interface RibbonTip {
  x: number;
  y: number;
  z: number;
}

/** A low curved ribbon rooted at the origin, leaning outward as it rises. */
const appendRibbon = (
  positions: number[],
  uvs: number[],
  indices: number[],
  ribbon: RibbonSpec
): RibbonTip => {
  const rings: number[] = [];
  let along = 0;
  let rise = 0;
  const step = ribbon.length / ribbon.segments;
  const cosYaw = Math.cos(ribbon.yaw);
  const sinYaw = Math.sin(ribbon.yaw);

  for (let segment = 0; segment <= ribbon.segments; segment += 1) {
    const t = segment / ribbon.segments;
    const half = ribbon.baseHalf + (ribbon.tipHalf - ribbon.baseHalf) * t;
    const bend = ribbon.lean * t + ribbon.curl * t * t;
    if (segment > 0) {
      const prev = (segment - 1) / ribbon.segments;
      const prevBend = ribbon.lean * prev + ribbon.curl * prev * prev;
      const mid = (prevBend + bend) * 0.5;
      along += Math.sin(mid) * step;
      rise += Math.cos(mid) * step;
    }
    const drift = ribbon.curl * 0.04 * t * t;
    const start = positions.length / 3;
    const edge = (z: number, u: number) => {
      positions.push(
        along * cosYaw - z * sinYaw,
        rise,
        along * sinYaw + z * cosYaw
      );
      uvs.push(u, t);
    };
    edge(-half + drift, 0);
    edge(half + drift, 1);
    rings.push(start);
  }

  for (let segment = 0; segment < ribbon.segments; segment += 1) {
    const a = rings[segment] ?? 0;
    const b = rings[segment + 1] ?? a;
    indices.push(a, a + 1, b + 1, a, b + 1, b);
  }

  const tip = rings[rings.length - 1] ?? 0;
  return {
    x: ((positions[tip * 3] ?? 0) + (positions[(tip + 1) * 3] ?? 0)) / 2,
    y: positions[tip * 3 + 1] ?? rise,
    z: ((positions[tip * 3 + 2] ?? 0) + (positions[(tip + 1) * 3 + 2] ?? 0)) / 2,
  };
};

const appendCattail = (
  positions: number[],
  uvs: number[],
  indices: number[],
  tip: RibbonTip,
  yaw: number
): void => {
  const hw = 0.02;
  const hh = 0.046;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const start = positions.length / 3;
  const pod: Array<[number, number]> = [
    [0, -hh * 0.15],
    [hw, hh * 0.42],
    [0, hh],
    [-hw, hh * 0.42],
  ];
  for (const [px, py] of pod) {
    positions.push(
      tip.x + px * cosYaw,
      tip.y + py,
      tip.z + px * sinYaw
    );
    uvs.push(px < 0 ? 0 : 1, py > 0 ? 1 : 0);
  }
  indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
};

const ribbonGeometry = (ribbons: RibbonSpec[], pods: boolean[]): THREE.BufferGeometry => {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  ribbons.forEach((ribbon, index) => {
    const tip = appendRibbon(positions, uvs, indices, ribbon);
    if (pods[index]) appendCattail(positions, uvs, indices, tip, ribbon.yaw);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
};

/** Three low, wide, splayed meadow leaves. Rooted at the origin. */
const createGrassTuftGeometry = (): THREE.BufferGeometry =>
  ribbonGeometry(
    [
      { yaw: 0.18, lean: 0.92, curl: 0.48, length: 0.12, baseHalf: 0.072, tipHalf: 0.012, segments: 4 },
      { yaw: 2.28, lean: 0.74, curl: -0.36, length: 0.1, baseHalf: 0.064, tipHalf: 0.01, segments: 4 },
      { yaw: 4.32, lean: 1.02, curl: 0.42, length: 0.114, baseHalf: 0.068, tipHalf: 0.011, segments: 4 },
    ],
    [false, false, false]
  );

/** A small stand of soft cattail stems, two of them tipped with a pod. */
const createReedGeometry = (): THREE.BufferGeometry =>
  ribbonGeometry(
    [
      { yaw: 0.35, lean: 0.16, curl: 0.08, length: 0.34, baseHalf: 0.013, tipHalf: 0.005, segments: 4 },
      { yaw: 2.35, lean: -0.12, curl: -0.05, length: 0.27, baseHalf: 0.011, tipHalf: 0.004, segments: 4 },
      { yaw: 4.15, lean: 0.2, curl: 0.1, length: 0.31, baseHalf: 0.012, tipHalf: 0.005, segments: 4 },
    ],
    [true, false, true]
  );

/** A flat sage disc with a watercolor notch, lying on the XZ plane. */
const createLilyGeometry = (): THREE.BufferGeometry => {
  const shape = new THREE.Shape();
  const radius = 0.5;
  const notch = 0.58;
  shape.absarc(0, 0, radius, notch * 0.5, Math.PI * 2 - notch * 0.5, false);
  shape.lineTo(0, 0);
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape, 12);
  geometry.rotateX(-Math.PI / 2);
  geometry.computeVertexNormals();
  return geometry;
};

/** Wheel discs roll around local X. Radius matches CART_WHEEL_RADIUS. */
const wheelDisc = (radius: number, thickness: number): THREE.CylinderGeometry => {
  const geometry = new THREE.CylinderGeometry(radius, radius, thickness, 12);
  geometry.rotateZ(Math.PI / 2);
  return geometry;
};

const createLifeKit = (): LifeKit => {
  const trunk = new THREE.CylinderGeometry(0.045, 0.062, 1, 7);
  trunk.translate(0, 0.5, 0);
  const cone = new THREE.ConeGeometry(1, 1, 10);
  cone.translate(0, 0.5, 0);
  const stem = new THREE.CylinderGeometry(0.006, 0.008, 1, 5);
  stem.translate(0, 0.5, 0);
  const cartHandle = new THREE.CylinderGeometry(0.011, 0.012, 0.24, 6);
  cartHandle.rotateX(Math.PI / 2);
  return {
    trunk,
    cone,
    sphere: new THREE.SphereGeometry(1, 16, 12),
    stem,
    blossom: new THREE.SphereGeometry(0.02, 8, 6),
    shadow: new THREE.CircleGeometry(1, 16),
    leg: new THREE.CylinderGeometry(0.015, 0.018, 0.1, 6),
    cloak: new THREE.CapsuleGeometry(0.056, 0.08, 3, 8),
    head: new THREE.SphereGeometry(0.042, 12, 10),
    eye: new THREE.SphereGeometry(0.007, 6, 6),
    pip: new THREE.SphereGeometry(0.036, 12, 10),
    pipRing: new THREE.TorusGeometry(0.052, 0.011, 8, 18),
    halo: new THREE.RingGeometry(0.26, 0.42, 28),
    warnRing: new THREE.RingGeometry(0.5, 0.64, 40),
    lantern: new THREE.SphereGeometry(0.02, 8, 8),
    scarf: new THREE.TorusGeometry(0.046, 0.013, 6, 12),
    brim: new THREE.CylinderGeometry(0.064, 0.07, 0.012, 10),
    boatHull: translatedBox(0.1, 0.048, 0.22, 0, 0.008, -0.02),
    boatBow: boatBowGeometry(),
    boatSeat: translatedBox(0.072, 0.012, 0.03, 0, 0.042, -0.01),
    birdBody: new THREE.SphereGeometry(1, 8, 6),
    birdWing: new THREE.BoxGeometry(0.11, 0.012, 0.04),
    grassTuft: createGrassTuftGeometry(),
    reed: createReedGeometry(),
    lily: createLilyGeometry(),
    cartBed: new THREE.BoxGeometry(0.2, 0.032, 0.24),
    cartRail: new THREE.BoxGeometry(0.014, 0.042, 0.24),
    cartHandle,
    cartWheel: wheelDisc(CART_WHEEL_RADIUS, 0.016),
    cartRim: wheelDisc(CART_WHEEL_RADIUS + 0.008, 0.008),
    cartSack: new THREE.SphereGeometry(0.042, 8, 6),
    cartPumpkin: new THREE.SphereGeometry(0.038, 8, 6),
    cartCrate: new THREE.BoxGeometry(0.072, 0.048, 0.064),
    cartStem: new THREE.CylinderGeometry(0.006, 0.008, 0.028, 5),
  };
};

const translatedBox = (
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number
): THREE.BoxGeometry => {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  geometry.translate(x, y, z);
  return geometry;
};

const boatBowGeometry = (): THREE.ConeGeometry => {
  const bow = new THREE.ConeGeometry(0.05, 0.11, 4);
  bow.rotateX(Math.PI / 2);
  bow.translate(0, 0.016, 0.13);
  return bow;
};

const useLifeKit = (): LifeKit => {
  const kit = useMemo(createLifeKit, []);
  useEffect(() => {
    const geometries = Object.values(kit);
    return () => {
      for (const geometry of geometries) geometry.dispose();
    };
  }, [kit]);
  return kit;
};

const useStandardMaterial = (
  color: string,
  roughness: number,
  options?: {
    map?: THREE.Texture | null;
    emissive?: string;
    emissiveIntensity?: number;
  }
): THREE.MeshStandardMaterial => {
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness: 0.02,
        map: options?.map ?? null,
        emissive: options?.emissive ?? "#000000",
        emissiveIntensity: options?.emissiveIntensity ?? 0,
      }),
    [
      color,
      roughness,
      options?.map,
      options?.emissive,
      options?.emissiveIntensity,
    ]
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

const useStoryMaterial = (
  color: string,
  roughness: number,
  cacheKey: string,
  inkRimStrength: number,
  pigmentPooling: number,
  warmCoolShift: number,
  grainStrength: number,
  map?: THREE.Texture | null,
  metalness = 0.02
): THREE.MeshStandardMaterial => {
  const material = useMemo(() => {
    const next = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      map: map ?? null,
    });
    return applyStorybookWatercolor(next, {
      cacheKey,
      inkRimStrength,
      pigmentPooling,
      warmCoolShift,
      grainStrength,
    });
  }, [
    cacheKey,
    color,
    grainStrength,
    inkRimStrength,
    map,
    metalness,
    pigmentPooling,
    roughness,
    warmCoolShift,
  ]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

interface TreePlacement {
  id: string;
  x: number;
  y: number;
  z: number;
  kind: "pine" | "broadleaf";
  scale: number;
  phase: number;
  yaw: number;
}

interface FlowerPlacement {
  id: string;
  x: number;
  y: number;
  z: number;
  height: number;
  colorIndex: number;
  phase: number;
}

const collectNature = (
  world: VillageWorld
): { trees: TreePlacement[]; flowers: FlowerPlacement[] } => {
  const trees: TreePlacement[] = [];
  const flowers: FlowerPlacement[] = [];
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.foliage === "none" || tile.terrain === "water") continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    if (!isInVillageBounds(coord.gx, coord.gz, world.width, world.height)) {
      continue;
    }
    const [wx, wz] = gridToWorldXZ(
      coord.gx,
      coord.gz,
      world.width,
      world.height
    );
    const y = elevationToWorldY(tile.elevation);
    if (tile.foliage === "trees") {
      const grove = hash32(`grove:${coord.gx}:${coord.gz}`);
      const count = 2 + (grove % 2);
      const base = unit(grove) * Math.PI * 2;
      for (let i = 0; i < count; i += 1) {
        const h = hash32(`tree:${coord.gx}:${coord.gz}:${i}`);
        const angle = base + (i / count) * Math.PI * 2 + (unit(h) - 0.5) * 0.55;
        const radius =
          0.14 + unit(hash32(`tree-r:${coord.gx}:${coord.gz}:${i}`)) * 0.28;
        const boost =
          1.45 + unit(hash32(`tree-b:${coord.gx}:${coord.gz}:${i}`)) * 0.2;
        trees.push({
          id: `tree:${coord.gx},${coord.gz}:${i}`,
          x: wx + Math.cos(angle) * radius,
          y,
          z: wz + Math.sin(angle) * radius,
          kind: unit(h) > 0.48 ? "pine" : "broadleaf",
          scale:
            (0.86 + unit(hash32(`tree-s:${coord.gx}:${coord.gz}:${i}`)) * 0.38) *
            boost,
          phase: unit(h) * Math.PI * 2,
          yaw:
            unit(hash32(`tree-y:${coord.gx}:${coord.gz}:${i}`)) * Math.PI * 2,
        });
      }
    } else {
      for (let i = 0; i < 6; i += 1) {
        const h = hash32(`flower:${coord.gx}:${coord.gz}:${i}`);
        const angle = (i / 6) * Math.PI * 2 + (unit(h) - 0.5) * 0.4;
        const radius = i === 0 ? 0.03 : 0.08 + unit(h) * 0.16;
        flowers.push({
          id: `flower:${coord.gx},${coord.gz}:${i}`,
          x: wx + Math.cos(angle) * radius,
          y,
          z: wz + Math.sin(angle) * radius,
          height:
            0.055 +
            unit(hash32(`flower-h:${coord.gx}:${coord.gz}:${i}`)) * 0.06,
          colorIndex:
            (hash32(`flower-c:${coord.gx}:${coord.gz}:${i}`) + i) %
            FLOWER_COLORS.length,
          phase: unit(h) * Math.PI * 2,
        });
      }
    }
  }
  trees.sort((a, b) => a.id.localeCompare(b.id));
  flowers.sort((a, b) => a.id.localeCompare(b.id));
  return { trees, flowers };
};

interface GrassTuft {
  x: number;
  y: number;
  z: number;
  yaw: number;
  phase: number;
  width: number;
  height: number;
  pigment: number;
}

const GRASS_CAP = 640;

type ClusterKind = "tree" | "shore" | "hill" | "wall";

interface ClusterSite {
  gx: number;
  gz: number;
  wx: number;
  wz: number;
  y: number;
  kind: ClusterKind;
  biasX: number;
  biasZ: number;
  count: number;
}

const CLUSTER_RANK: Record<ClusterKind, number> = {
  tree: 4,
  shore: 3,
  wall: 2,
  hill: 1,
};

const grassCanGrow = (
  world: VillageWorld,
  field: VillageField | undefined,
  x: number,
  z: number
): boolean => {
  const cell = worldXZToGrid(x, z, world.width, world.height);
  if (!cell) return false;
  const tile = getTileAt(world, cell.gx, cell.gz);
  if (tile.terrain !== "meadow" && tile.terrain !== "hill") return false;
  if (tile.hasPath) return false;
  if (getBuildingAt(world, cell.gx, cell.gz)) return false;
  if (field && field.sampleWaterDistance(x, z) <= 0.05) return false;
  return true;
};

const grassGroundY = (
  field: VillageField | undefined,
  x: number,
  z: number,
  fallback: number
): number => {
  if (!field) return fallback + 0.004;
  const sampled = field.sampleHeight(x, z);
  return (Number.isFinite(sampled) ? sampled : fallback) + 0.004;
};

/**
 * Lush clumps at tree bases, banks, hill lips, and wall feet.
 * Open meadow tiles stay painted and empty.
 */
const collectGrass = (
  world: VillageWorld,
  field: VillageField | undefined,
  features: DerivedVillageFeatures,
  trees: TreePlacement[]
): GrassTuft[] => {
  const sites = new Map<string, ClusterSite>();
  const consider = (
    gx: number,
    gz: number,
    kind: ClusterKind,
    biasX: number,
    biasZ: number,
    count: number
  ) => {
    if (!isInVillageBounds(gx, gz, world.width, world.height)) return;
    const tile = getTileAt(world, gx, gz);
    if (tile.terrain !== "meadow" && tile.terrain !== "hill") return;
    if (tile.hasPath) return;
    if (getBuildingAt(world, gx, gz)) return;
    const key = tileKey(gx, gz);
    const prev = sites.get(key);
    if (prev && CLUSTER_RANK[prev.kind] >= CLUSTER_RANK[kind]) return;
    const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
    const fallback = elevationToWorldY(tile.elevation);
    const sampled = field ? field.sampleHeight(wx, wz) : fallback;
    sites.set(key, {
      gx,
      gz,
      wx,
      wz,
      y: Number.isFinite(sampled) ? sampled : fallback,
      kind,
      biasX,
      biasZ,
      count,
    });
  };

  for (let gz = 0; gz < world.height; gz += 1) {
    for (let gx = 0; gx < world.width; gx += 1) {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain === "water" || tile.hasPath) continue;
      let waterX = 0;
      let waterZ = 0;
      let waterCount = 0;
      let treeX = 0;
      let treeZ = 0;
      let treeNear = false;
      let hillX = 0;
      let hillZ = 0;
      let hillEdge = false;
      let wallNear = tile.hasWall;
      for (const dir of SHORE_DIRS) {
        const nx = gx + dir.dx;
        const nz = gz + dir.dz;
        if (!isInVillageBounds(nx, nz, world.width, world.height)) {
          if (tile.terrain === "hill") {
            hillEdge = true;
            hillX += dir.dx;
            hillZ += dir.dz;
          }
          continue;
        }
        const neighbor = getTileAt(world, nx, nz);
        if (neighbor.terrain === "water") {
          waterCount += 1;
          waterX += dir.dx;
          waterZ += dir.dz;
        }
        if (neighbor.foliage === "trees" && tile.foliage !== "trees") {
          treeNear = true;
          treeX += dir.dx;
          treeZ += dir.dz;
        }
        if (neighbor.terrain !== tile.terrain && neighbor.terrain !== "water") {
          hillEdge = true;
          hillX += dir.dx;
          hillZ += dir.dz;
        } else if (neighbor.elevation !== tile.elevation && neighbor.terrain !== "water") {
          hillEdge = true;
          hillX += dir.dx;
          hillZ += dir.dz;
        }
        if (neighbor.hasWall) wallNear = true;
      }
      if (waterCount > 0) consider(gx, gz, "shore", waterX, waterZ, 3);
      else if (treeNear) consider(gx, gz, "tree", treeX, treeZ, 2);
      else if (wallNear) consider(gx, gz, "wall", 0, 0, tile.hasWall ? 3 : 2);
      else if (hillEdge) consider(gx, gz, "hill", hillX, hillZ, 2);
    }
  }

  for (const cliff of features.cliffs) {
    const dir = SHORE_DIRS.find((step) => step.bit === cliffBit(cliff.dir));
    consider(cliff.gx, cliff.gz, "hill", dir?.dx ?? 0, dir?.dz ?? 0, 2);
  }

  const tufts: GrassTuft[] = [];
  const occupied: Array<[number, number]> = [];
  const crowded = (x: number, z: number): boolean =>
    occupied.some(([ox, oz]) => Math.hypot(ox - x, oz - z) < 0.15);

  const place = (
    x: number,
    z: number,
    fallbackY: number,
    seed: string
  ): boolean => {
    if (tufts.length >= GRASS_CAP) return false;
    if (crowded(x, z)) return false;
    if (!grassCanGrow(world, field, x, z)) return false;
    const h = hash32(seed);
    occupied.push([x, z]);
    tufts.push({
      x,
      y: grassGroundY(field, x, z, fallbackY),
      z,
      yaw: unit(hash32(`${seed}:yaw`)) * Math.PI * 2,
      phase: unit(h) * Math.PI * 2,
      width: 1.05 + unit(hash32(`${seed}:w`)) * 0.62,
      height: 0.7 + unit(hash32(`${seed}:h`)) * 0.38,
      pigment: hash32(`${seed}:pig`) % MEADOW_PIGMENTS.length,
    });
    return true;
  };

  for (const tree of trees) {
    const count = tree.kind === "broadleaf" ? 4 : 3;
    for (let i = 0; i < count; i += 1) {
      const seed = `tree-clump:${tree.id}:${i}`;
      const angle =
        tree.yaw +
        (i / count) * Math.PI * 2 +
        (unit(hash32(seed)) - 0.5) * 0.7;
      const radius = 0.18 + unit(hash32(`${seed}:r`)) * 0.26;
      place(
        tree.x + Math.cos(angle) * radius,
        tree.z + Math.sin(angle) * radius,
        tree.y,
        seed
      );
    }
  }

  const ordered = [...sites.values()].sort(
    (a, b) => a.gx - b.gx || a.gz - b.gz || a.kind.localeCompare(b.kind)
  );
  for (const site of ordered) {
    const bias = Math.hypot(site.biasX, site.biasZ);
    const bx = bias > 0 ? site.biasX / bias : 0;
    const bz = bias > 0 ? site.biasZ / bias : 0;
    for (let i = 0; i < site.count; i += 1) {
      const seed = `clump:${world.seed}:${site.gx}:${site.gz}:${site.kind}:${i}`;
      const h = hash32(seed);
      const angle = unit(h) * Math.PI * 2;
      const radius =
        site.kind === "wall"
          ? 0.32 + unit(hash32(`${seed}:r`)) * 0.1
          : 0.08 +
            unit(hash32(`${seed}:r`)) * (site.kind === "tree" ? 0.22 : 0.28);
      const toward =
        site.kind === "shore" || site.kind === "hill"
          ? 0.16 + unit(h) * 0.14
          : 0.04;
      const x = site.wx + bx * toward + Math.cos(angle) * radius;
      const z = site.wz + bz * toward + Math.sin(angle) * radius;
      if (!place(x, z, site.y, seed)) place(site.wx, site.wz, site.y, `${seed}:center`);
    }
  }
  return tufts;
};

const cliffBit = (dir: "n" | "e" | "s" | "w"): number => {
  if (dir === "n") return VILLAGE_CARDINAL_BITS.N;
  if (dir === "e") return VILLAGE_CARDINAL_BITS.E;
  if (dir === "s") return VILLAGE_CARDINAL_BITS.S;
  return VILLAGE_CARDINAL_BITS.W;
};

interface ReedPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  phase: number;
  scale: number;
  height: number;
  pigment: number;
}

interface LilyPlacement {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  phase: number;
  pigment: number;
}

const LILY_CAP = 12;

const bankIsOpen = (
  world: VillageWorld,
  gx: number,
  gz: number,
  bridges: Set<string>
): boolean => {
  if (!isInVillageBounds(gx, gz, world.width, world.height)) return false;
  if (bridges.has(tileKey(gx, gz))) return false;
  const tile = getTileAt(world, gx, gz);
  if (tile.hasPath || tile.terrain === "water") return false;
  if (getBuildingAt(world, gx, gz)) return false;
  return true;
};

const shoreBend = (
  lands: Array<(typeof SHORE_DIRS)[number]>
): boolean => {
  if (lands.length >= 3) return true;
  if (lands.length !== 2) return false;
  const a = lands[0];
  const b = lands[1];
  if (!a || !b) return false;
  return !(a.dx === -b.dx && a.dz === -b.dz);
};

/**
 * Cattails on open banks, and a few pads in calm bends.
 * Paths, bridges, and building pads are left clear.
 */
const collectShoreLife = (
  world: VillageWorld,
  features: DerivedVillageFeatures,
  field: VillageField | undefined
): { reeds: ReedPlacement[]; lilies: LilyPlacement[] } => {
  const bridges = new Set(
    features.bridges.map((bridge) => tileKey(bridge.gx, bridge.gz))
  );
  const reeds: ReedPlacement[] = [];
  const lilyCandidates: Array<LilyPlacement & { rank: number }> = [];
  const shores = [...features.shorelines].sort(
    (a, b) => a.gx - b.gx || a.gz - b.gz
  );

  for (const shore of shores) {
    if (!bankIsOpen(world, shore.gx, shore.gz, bridges)) continue;
    const land = getTileAt(world, shore.gx, shore.gz);
    const [wx, wz] = gridToWorldXZ(
      shore.gx,
      shore.gz,
      world.width,
      world.height
    );
    const fallbackY = elevationToWorldY(land.elevation);
    const facing = SHORE_DIRS.filter((dir) => (shore.waterMask & dir.bit) !== 0);
    const perEdge = facing.length > 1 ? 1 : 2;

    for (const dir of facing) {
      const nx = shore.gx + dir.dx;
      const nz = shore.gz + dir.dz;
      if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
      const water = getTileAt(world, nx, nz);
      if (water.terrain !== "water" || water.hasPath) continue;
      if (bridges.has(tileKey(nx, nz))) continue;
      if (unit(hash32(`reed-skip:${world.seed}:${shore.gx}:${shore.gz}:${dir.bit}`)) < 0.16) {
        continue;
      }
      for (let i = 0; i < perEdge; i += 1) {
        const seed = `reed:${world.seed}:${shore.gx}:${shore.gz}:${dir.bit}:${i}`;
        const along = (i === 0 ? -1 : 1) * (0.1 + unit(hash32(`${seed}:a`)) * 0.16);
        const inset = 0.3 + unit(hash32(`${seed}:i`)) * 0.14;
        const x = wx + dir.dx * inset + -dir.dz * along;
        const z = wz + dir.dz * inset + dir.dx * along;
        const cell = worldXZToGrid(x, z, world.width, world.height);
        if (cell) {
          const under = getTileAt(world, cell.gx, cell.gz);
          if (under.hasPath || bridges.has(tileKey(cell.gx, cell.gz))) continue;
          if (getBuildingAt(world, cell.gx, cell.gz)) continue;
        }
        let y = fallbackY;
        if (field) {
          const sampled = field.sampleHeight(x, z);
          if (Number.isFinite(sampled)) y = sampled;
        }
        if (y < WATER_SURFACE_Y) y = WATER_SURFACE_Y + 0.012;
        const h = hash32(seed);
        reeds.push({
          x,
          y,
          z,
          yaw: Math.atan2(dir.dx, dir.dz) + (unit(hash32(`${seed}:yaw`)) - 0.5) * 0.8,
          phase: unit(h) * Math.PI * 2,
          scale: 0.82 + unit(hash32(`${seed}:s`)) * 0.36,
          height: 0.78 + unit(hash32(`${seed}:h`)) * 0.4,
          pigment: hash32(`${seed}:pig`) % REED_PIGMENTS.length,
        });
      }
    }
  }

  const seenWater = new Set<string>();
  for (const shore of shores) {
    for (const dir of SHORE_DIRS) {
      if ((shore.waterMask & dir.bit) === 0) continue;
      const nx = shore.gx + dir.dx;
      const nz = shore.gz + dir.dz;
      if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
      const key = tileKey(nx, nz);
      if (seenWater.has(key) || bridges.has(key)) continue;
      const water = getTileAt(world, nx, nz);
      if (water.terrain !== "water" || water.hasPath) continue;
      const lands = SHORE_DIRS.filter((step) => {
        const lx = nx + step.dx;
        const lz = nz + step.dz;
        if (!isInVillageBounds(lx, lz, world.width, world.height)) return false;
        return getTileAt(world, lx, lz).terrain !== "water";
      });
      if (!shoreBend(lands)) continue;
      seenWater.add(key);
      let sx = 0;
      let sz = 0;
      for (const land of lands) {
        sx += land.dx;
        sz += land.dz;
      }
      const mag = Math.hypot(sx, sz) || 1;
      const [wwx, wwz] = gridToWorldXZ(nx, nz, world.width, world.height);
      const seed = `lily:${world.seed}:${nx}:${nz}`;
      const inset = 0.14 + unit(hash32(`${seed}:i`)) * 0.12;
      let x = wwx - (sx / mag) * inset;
      let z = wwz - (sz / mag) * inset;
      if (field && field.sampleWaterDistance(x, z) > -0.03) {
        x = wwx - (sx / mag) * 0.26;
        z = wwz - (sz / mag) * 0.26;
        if (field.sampleWaterDistance(x, z) > -0.015) continue;
      }
      lilyCandidates.push({
        x,
        z,
        yaw: unit(hash32(`${seed}:yaw`)) * Math.PI * 2,
        scale: 0.22 + unit(hash32(`${seed}:s`)) * 0.16,
        phase: unit(hash32(seed)) * Math.PI * 2,
        pigment: hash32(`${seed}:pig`) % LILY_PIGMENTS.length,
        rank: hash32(seed),
      });
    }
  }

  lilyCandidates.sort((a, b) => a.rank - b.rank || a.x - b.x);
  const lilies: LilyPlacement[] = [];
  for (const lily of lilyCandidates) {
    if (lilies.length >= LILY_CAP) break;
    const close = lilies.some(
      (other) => Math.hypot(other.x - lily.x, other.z - lily.z) < 0.9
    );
    if (close) continue;
    lilies.push(lily);
  }
  return { reeds, lilies };
};

interface CanopyCluster {
  position: readonly [number, number, number];
  scale: readonly [number, number, number];
  sun: number;
}

/** Four irregular, overlapping spruce tiers. Local space, before tree scale. */
const PINE_CLUSTERS: readonly CanopyCluster[] = [
  { position: [0.03, 0.16, -0.025], scale: [0.4, 0.44, 0.34], sun: 0.18 },
  { position: [-0.04, 0.4, 0.03], scale: [0.31, 0.38, 0.33], sun: 0.42 },
  { position: [0.025, 0.62, -0.02], scale: [0.22, 0.34, 0.2], sun: 0.7 },
  { position: [-0.015, 0.86, 0.018], scale: [0.14, 0.3, 0.15], sun: 0.94 },
];

/** Five squashed, overlapping oak puffs. Lower clumps stay in shade. */
const OAK_CLUSTERS: readonly CanopyCluster[] = [
  { position: [-0.12, 0.46, 0.08], scale: [0.3, 0.2, 0.26], sun: 0.12 },
  { position: [0.15, 0.5, -0.06], scale: [0.26, 0.18, 0.3], sun: 0.28 },
  { position: [-0.05, 0.62, -0.13], scale: [0.28, 0.19, 0.24], sun: 0.5 },
  { position: [0.08, 0.74, 0.07], scale: [0.24, 0.16, 0.22], sun: 0.84 },
  { position: [-0.02, 0.88, -0.01], scale: [0.18, 0.14, 0.2], sun: 0.98 },
];

const BIRD_LAYOUT = [
  { radius: 5.4, height: 4.55, speed: 0.15, flap: 3.4, scale: 1 },
  { radius: 6.35, height: 5.15, speed: 0.12, flap: 2.9, scale: 0.86 },
  { radius: 7.15, height: 4.8, speed: 0.17, flap: 3.8, scale: 1.06 },
  { radius: 5.75, height: 5.65, speed: 0.11, flap: 2.6, scale: 0.74 },
  { radius: 6.85, height: 5.35, speed: 0.14, flap: 3.2, scale: 0.94 },
  { radius: 4.85, height: 4.3, speed: 0.18, flap: 4.1, scale: 0.8 },
] as const;

interface BirdSpec {
  radius: number;
  height: number;
  speed: number;
  flap: number;
  scale: number;
  phase: number;
}

const flockFor = (seed: number): BirdSpec[] => {
  const count = 4 + (hash32(`birds:${seed}`) % 3);
  return BIRD_LAYOUT.slice(0, count).map((bird, index) => ({
    radius: bird.radius,
    height: bird.height,
    speed: bird.speed,
    flap: bird.flap,
    scale: bird.scale,
    phase: unit(hash32(`bird-phase:${seed}:${index}`)) * Math.PI * 2,
  }));
};

interface BoatPlacement {
  id: string;
  x: number;
  z: number;
  yaw: number;
  phase: number;
  rank: number;
}

const collectBoats = (
  world: VillageWorld,
  shorelines: VillageShorelineFeature[],
  field: VillageField | undefined
): BoatPlacement[] => {
  const gather = (openOnly: boolean): BoatPlacement[] => {
    const byWater = new Map<string, BoatPlacement>();
    for (const shore of shorelines) {
      const land = getTileAt(world, shore.gx, shore.gz);
      if (land.terrain === "water") continue;
      const [wx, wz] = gridToWorldXZ(
        shore.gx,
        shore.gz,
        world.width,
        world.height
      );
      for (const dir of SHORE_DIRS) {
        if ((shore.waterMask & dir.bit) === 0) continue;
        const nx = shore.gx + dir.dx;
        const nz = shore.gz + dir.dz;
        if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
        const water = getTileAt(world, nx, nz);
        if (water.terrain !== "water" || water.hasPath) continue;
        const fx = nx + dir.dx;
        const fz = nz + dir.dz;
        const beyondIn = isInVillageBounds(fx, fz, world.width, world.height);
        const beyondOpen =
          !beyondIn || getTileAt(world, fx, fz).terrain === "water";
        if (openOnly && !beyondOpen) continue;
        let offshore = 0.78;
        let x = wx + dir.dx * offshore;
        let z = wz + dir.dz * offshore;
        if (field) {
          let distance = field.sampleWaterDistance(x, z);
          if (distance > -0.08) {
            offshore = 1.05;
            x = wx + dir.dx * offshore;
            z = wz + dir.dz * offshore;
            distance = field.sampleWaterDistance(x, z);
          }
          if (distance > -0.02) continue;
        }
        const key = `${nx},${nz}`;
        const id = `boat:${key}`;
        const rank = hash32(id);
        const existing = byWater.get(key);
        if (existing && existing.rank <= rank) continue;
        byWater.set(key, {
          id,
          x,
          z,
          yaw:
            Math.atan2(-dir.dz, dir.dx) +
            (unit(hash32(`${id}:yaw`)) - 0.5) * 0.35,
          phase: unit(hash32(`${id}:phase`)) * Math.PI * 2,
          rank,
        });
      }
    }
    return [...byWater.values()];
  };

  const strict = gather(true);
  const pool = (strict.length >= 2 ? strict : gather(false)).sort(
    (a, b) => a.rank - b.rank || a.id.localeCompare(b.id)
  );
  if (pool.length === 0) return [];
  const wanted = Math.min(4, 2 + (hash32(`boats:${world.seed}`) % 3));
  const picked: BoatPlacement[] = [];
  for (const boat of pool) {
    if (picked.length >= wanted) break;
    const crowded = picked.some(
      (other) => Math.hypot(other.x - boat.x, other.z - boat.z) < 1.25
    );
    if (crowded) continue;
    picked.push(boat);
  }
  if (picked.length < Math.min(2, pool.length)) {
    for (const boat of pool) {
      if (picked.length >= Math.min(wanted, pool.length)) break;
      if (picked.some((other) => other.id === boat.id)) continue;
      picked.push(boat);
    }
  }
  return picked.slice(0, 4);
};

interface BridgeAnchor {
  x: number;
  z: number;
  deck: number;
}

type LifeAgent = VillageSimState["agents"][number];

const segmentBridges = (
  agent: LifeAgent,
  world: VillageWorld,
  bridges: Map<string, number>
): BridgeAnchor[] => {
  const anchors: BridgeAnchor[] = [];
  const push = (gx: number, gz: number) => {
    const deck = bridges.get(tileKey(gx, gz));
    if (deck === undefined) return;
    const [x, z] = gridToWorldXZ(gx, gz, world.width, world.height);
    if (anchors.some((anchor) => anchor.x === x && anchor.z === z)) return;
    anchors.push({ x, z, deck });
  };
  const path = agent.path;
  if (path.length === 0) {
    const cell = worldXZToGrid(
      agent.worldX,
      agent.worldZ,
      world.width,
      world.height
    );
    if (cell) push(cell.gx, cell.gz);
    return anchors;
  }
  const last = path.length - 1;
  const index = Math.max(0, Math.min(agent.segmentIndex, last));
  const from = path[index];
  if (from) push(from.gx, from.gz);
  if (index < last) {
    const to = path[index + 1];
    if (to) push(to.gx, to.gz);
  }
  return anchors;
};

const bridgeDeckTop = (deckY: number, distanceFromCenter: number): number => {
  const endTop = deckY + PATH_SURFACE;
  const centerTop = deckY + BRIDGE_CROWN;
  const x = Math.min(BRIDGE_HALF_SPAN, Math.max(0, distanceFromCenter));
  return (
    endTop +
    Math.cos((x / (BRIDGE_HALF_SPAN * 2)) * Math.PI) * (centerTop - endTop)
  );
};

/**
 * Sculpted hills lift walkers. Bridge spans keep the stone deck, then blend
 * back to the land tile so the riverbank dip does not swallow the path.
 */
const villagerDisplayY = (
  agent: LifeAgent,
  world: VillageWorld,
  field: VillageField | undefined,
  bridges: Map<string, number>
): number => {
  if (!field) return agent.worldY;
  const anchors = segmentBridges(agent, world, bridges);
  if (anchors.length === 0) {
    const y = field.sampleHeight(agent.worldX, agent.worldZ);
    return Number.isFinite(y) ? y : agent.worldY;
  }
  let nearest = anchors[0]!;
  let best = Infinity;
  for (const anchor of anchors) {
    const distance = Math.hypot(
      agent.worldX - anchor.x,
      agent.worldZ - anchor.z
    );
    if (distance < best) {
      best = distance;
      nearest = anchor;
    }
  }
  if (best <= BRIDGE_HALF_SPAN) return bridgeDeckTop(nearest.deck, best);
  let landY = field.sampleHeight(agent.worldX, agent.worldZ);
  const path = agent.path;
  if (path.length > 0) {
    const last = path.length - 1;
    const index = Math.max(0, Math.min(agent.segmentIndex, last));
    const from = path[index];
    const to = index < last ? path[index + 1] : undefined;
    const land = [from, to].find(
      (coord) =>
        coord !== undefined && !bridges.has(tileKey(coord.gx, coord.gz))
    );
    if (land) {
      const [lx, lz] = gridToWorldXZ(
        land.gx,
        land.gz,
        world.width,
        world.height
      );
      const sampled = field.sampleHeight(lx, lz);
      if (Number.isFinite(sampled)) landY = sampled;
    }
  }
  if (!Number.isFinite(landY)) return agent.worldY;
  const blend = Math.min(1, (best - BRIDGE_HALF_SPAN) / (1 - BRIDGE_HALF_SPAN));
  return (
    nearest.deck +
    PATH_SURFACE +
    (landY - (nearest.deck + PATH_SURFACE)) * blend
  );
};

const createInstances = (
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  count: number,
  castShadow: boolean
): THREE.InstancedMesh | null => {
  if (count <= 0) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.count = count;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.raycast = ignoreRaycast;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
};

const trunkLean = (tree: TreePlacement): readonly [number, number] => {
  const amp = tree.kind === "broadleaf" ? 0.2 : 0.075;
  return [
    Math.sin(tree.phase * 1.7) * amp,
    Math.cos(tree.yaw + tree.phase * 0.6) * amp * 0.8,
  ];
};

const composeTreePart = (
  tree: TreePlacement,
  local: readonly [number, number, number],
  scale: readonly [number, number, number],
  swayX: number,
  swayZ: number
): void => {
  const [leanX, leanZ] = trunkLean(tree);
  scratch.position.set(tree.x, tree.y, tree.z);
  scratch.rotation.set(0, tree.yaw, 0);
  scratch.scale.setScalar(tree.scale);
  scratch.updateMatrix();
  scratchInner.position.set(0, 0, 0);
  scratchInner.rotation.set(swayX + leanX, 0, swayZ + leanZ);
  scratchInner.scale.set(1, 1, 1);
  scratchInner.updateMatrix();
  scratchPart.position.set(local[0], local[1], local[2]);
  scratchPart.rotation.set(0, 0, 0);
  scratchPart.scale.set(scale[0], scale[1], scale[2]);
  scratchPart.updateMatrix();
  scratchMatrix.multiplyMatrices(scratch.matrix, scratchInner.matrix);
  composed.multiplyMatrices(scratchMatrix, scratchPart.matrix);
};

const writeCanopy = (
  mesh: THREE.InstancedMesh | null,
  trees: TreePlacement[],
  clusters: readonly CanopyCluster[],
  time: number,
  paint: boolean
): void => {
  if (!mesh) return;
  let index = 0;
  for (const tree of trees) {
    const [swayX, swayZ] = windLean(
      time,
      tree.x,
      tree.z,
      tree.phase,
      canopyWindAmp(tree.kind)
    );
    for (const cluster of clusters) {
      composeTreePart(tree, cluster.position, cluster.scale, swayX, swayZ);
      mesh.setMatrixAt(index, composed);
      if (paint) {
        canopyPigment(canopyScratch, `${tree.id}:${index}`, cluster.sun);
        mesh.setColorAt(index, canopyScratch);
      }
      index += 1;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (paint && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
};

const writeTrunks = (
  mesh: THREE.InstancedMesh | null,
  trees: TreePlacement[],
  time: number
): void => {
  if (!mesh) return;
  for (let index = 0; index < trees.length; index += 1) {
    const tree = trees[index];
    if (!tree) continue;
    const [swayX, swayZ] = windLean(
      time,
      tree.x,
      tree.z,
      tree.phase,
      canopyWindAmp(tree.kind)
    );
    const bulk = 0.88 + unit(hash32(`${tree.id}:bulk`)) * 0.28;
    const scale: readonly [number, number, number] =
      tree.kind === "pine"
        ? [1.12 * bulk, 0.74, 1.06 * bulk]
        : [2.05 * bulk, 0.62, 1.7 * bulk];
    composeTreePart(tree, [0, 0, 0], scale, swayX, swayZ);
    mesh.setMatrixAt(index, composed);
  }
  mesh.instanceMatrix.needsUpdate = true;
};

/** Procedural cones are unit meshes scaled into this band. */
const PROCEDURAL_TREE_SCALE_MIN = 1.247;
const PROCEDURAL_TREE_SCALE_MAX = 2.046;
/**
 * Hero GLBs are already cottage-tall. The same organic variation stays in a
 * cozy 0.95–1.25 so oaks and pines rise behind cottages on the 20×20 map.
 */
const HERO_TREE_SCALE_MIN = 0.95;
const HERO_TREE_SCALE_MAX = 1.25;
const NO_TREES: TreePlacement[] = [];

/** Disc width under a canopy. Hero GLBs stay cottage-scale; cones use their mesh scale. */
const canopyShadowSpan = (tree: TreePlacement, hero: boolean): number => {
  const visual = hero ? heroTreeScale(tree.scale) : tree.scale * 0.62;
  const footprint = tree.kind === "broadleaf" ? 1.22 : 0.82;
  return footprint * visual;
};

const heroTreeScale = (scale: number): number => {
  const spread = clamp01(
    (scale - PROCEDURAL_TREE_SCALE_MIN) /
      (PROCEDURAL_TREE_SCALE_MAX - PROCEDURAL_TREE_SCALE_MIN)
  );
  return (
    HERO_TREE_SCALE_MIN +
    spread * (HERO_TREE_SCALE_MAX - HERO_TREE_SCALE_MIN)
  );
};

/** Warm sage in the shade, olive-gold where the crown catches the sun. */
const heroFoliageHex = (id: string): string => {
  const sun = 0.28 + unit(hash32(`${id}:sun`)) * 0.55;
  canopyPigment(canopyScratch, `${id}:foliage`, sun);
  return `#${canopyScratch.getHexString()}`;
};

function GlbTree({
  tree,
  template,
  dusk,
}: {
  tree: TreePlacement;
  template: THREE.Group;
  dusk: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const foliageHex = useMemo(() => heroFoliageHex(tree.id), [tree.id]);
  const cloned = useMemo(
    () => cloneStyledVillageModel(template, { foliageHex, dusk }),
    [dusk, foliageHex, template]
  );
  useEffect(() => () => disposeClonedVillageModel(cloned), [cloned]);

  useFrame(({ clock }) => {
    const node = group.current;
    if (!node) return;
    const time = clock.elapsedTime;
    const [leanX, leanZ] = windLean(
      time,
      tree.x,
      tree.z,
      tree.phase,
      tree.kind === "broadleaf" ? 0.07 : 0.046
    );
    node.rotation.x = leanX;
    node.rotation.z = leanZ;
  });

  return (
    <group
      ref={group}
      name={tree.id}
      position={[tree.x, tree.y, tree.z]}
      rotation={[0, tree.yaw, 0]}
      scale={heroTreeScale(tree.scale)}
    >
      <primitive object={cloned} />
    </group>
  );
}

const writeFlowers = (
  stems: THREE.InstancedMesh | null,
  blossoms: THREE.InstancedMesh | null,
  flowers: FlowerPlacement[],
  time: number,
  paint: boolean
): void => {
  for (let index = 0; index < flowers.length; index += 1) {
    const flower = flowers[index];
    if (!flower) continue;
    const sway = Math.sin(time * 1.45 + flower.phase) * 0.14;
    scratch.position.set(flower.x, flower.y, flower.z);
    scratch.rotation.set(0, 0, sway);
    scratch.scale.set(1, flower.height, 1);
    scratch.updateMatrix();
    stems?.setMatrixAt(index, scratch.matrix);
    const tipX = -Math.sin(sway) * flower.height;
    const tipY = Math.cos(sway) * flower.height;
    scratch.position.set(flower.x + tipX, flower.y + tipY, flower.z);
    scratch.rotation.set(0, 0, sway * 0.35);
    scratch.scale.set(1, 1, 1);
    scratch.updateMatrix();
    blossoms?.setMatrixAt(index, scratch.matrix);
    if (paint && blossoms) {
      canopyScratch.set(FLOWER_COLORS[flower.colorIndex] ?? FLOWER_COLORS[0]);
      blossoms.setColorAt(index, canopyScratch);
    }
  }
  if (stems) stems.instanceMatrix.needsUpdate = true;
  if (blossoms) {
    blossoms.instanceMatrix.needsUpdate = true;
    if (paint && blossoms.instanceColor)
      blossoms.instanceColor.needsUpdate = true;
  }
};

const paintCanopyShadow = (): THREE.CanvasTexture | null => {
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
    center,
    size * 0.05,
    center,
    center,
    size * 0.49
  );
  wash.addColorStop(0, "rgba(255,255,255,0.96)");
  wash.addColorStop(0.4, "rgba(255,255,255,0.7)");
  wash.addColorStop(0.76, "rgba(255,255,255,0.26)");
  wash.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = wash;
  context.fillRect(0, 0, size, size);
  context.globalCompositeOperation = "destination-out";
  const dapples: Array<[number, number, number]> = [
    [0.38, 0.42, 0.09],
    [0.62, 0.36, 0.07],
    [0.58, 0.64, 0.1],
    [0.34, 0.66, 0.06],
    [0.48, 0.52, 0.05],
  ];
  for (const [u, v, radius] of dapples) {
    const spot = context.createRadialGradient(
      u * size,
      v * size,
      0,
      u * size,
      v * size,
      radius * size
    );
    spot.addColorStop(0, "rgba(0,0,0,0.55)");
    spot.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = spot;
    context.beginPath();
    context.arc(u * size, v * size, radius * size, 0, Math.PI * 2);
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
};

const useCanopyShadowAssets = (): {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
} => {
  const assets = useMemo(() => {
    const texture = paintCanopyShadow();
    const geometry = texture
      ? new THREE.PlaneGeometry(1, 1)
      : new THREE.CircleGeometry(0.5, 24);
    const material = new THREE.MeshBasicMaterial({
      color: "#34362a",
      map: texture ?? undefined,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: true,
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

function TreeContactShadows({
  trees,
  oakHero,
  pineHero,
}: {
  trees: TreePlacement[];
  oakHero: boolean;
  pineHero: boolean;
}) {
  const { geometry, material } = useCanopyShadowAssets();
  const mesh = useMemo(() => {
    const next = createInstances(geometry, material, trees.length, false);
    if (next) next.renderOrder = 1;
    return next;
  }, [geometry, material, trees.length]);
  useEffect(() => () => mesh?.dispose(), [mesh]);

  useLayoutEffect(() => {
    if (!mesh) return;
    for (let index = 0; index < trees.length; index += 1) {
      const tree = trees[index];
      if (!tree) continue;
      const hero = tree.kind === "pine" ? pineHero : oakHero;
      const span = canopyShadowSpan(tree, hero);
      scratch.position.set(tree.x, tree.y + 0.02, tree.z);
      scratch.rotation.set(-Math.PI / 2, tree.yaw, 0);
      scratch.scale.set(span, span, 1);
      scratch.updateMatrix();
      mesh.setMatrixAt(index, scratch.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [mesh, oakHero, pineHero, trees]);

  if (!mesh) return null;
  return (
    <group name="village-tree-shadows">
      <primitive object={mesh} />
    </group>
  );
}

function StorybookGrove({
  trees,
  flowers,
  kit,
  trunk,
  canopy,
  stem,
  blossom,
  timeOfDay,
}: {
  trees: TreePlacement[];
  flowers: FlowerPlacement[];
  kit: LifeKit;
  trunk: THREE.Material;
  canopy: THREE.Material;
  stem: THREE.Material;
  blossom: THREE.Material;
  timeOfDay: VillageTimeOfDay;
}) {
  const oakModel = useVillageModel("oak");
  const pineModel = useVillageModel("pine");
  const pines = useMemo(
    () => trees.filter((tree) => tree.kind === "pine"),
    [trees]
  );
  const oaks = useMemo(
    () => trees.filter((tree) => tree.kind === "broadleaf"),
    [trees]
  );
  // Hero GLBs replace each kind once it loads. SSR and jsdom stay on the
  // instanced cones because useVillageModel resolves null there.
  const proceduralPines = pineModel ? NO_TREES : pines;
  const proceduralOaks = oakModel ? NO_TREES : oaks;
  const proceduralTrees =
    oakModel && pineModel
      ? NO_TREES
      : !oakModel && !pineModel
        ? trees
        : oakModel
          ? pines
          : oaks;
  const trunkMesh = useMemo(
    () => createInstances(kit.trunk, trunk, proceduralTrees.length, true),
    [kit.trunk, proceduralTrees.length, trunk]
  );
  const pineMesh = useMemo(
    () =>
      createInstances(
        kit.cone,
        canopy,
        proceduralPines.length * PINE_CLUSTERS.length,
        true
      ),
    [canopy, kit.cone, proceduralPines.length]
  );
  const oakMesh = useMemo(
    () =>
      createInstances(
        kit.sphere,
        canopy,
        proceduralOaks.length * OAK_CLUSTERS.length,
        true
      ),
    [canopy, kit.sphere, proceduralOaks.length]
  );
  const stemMesh = useMemo(
    () => createInstances(kit.stem, stem, flowers.length, false),
    [flowers.length, kit.stem, stem]
  );
  const blossomMesh = useMemo(
    () => createInstances(kit.blossom, blossom, flowers.length, false),
    [blossom, flowers.length, kit.blossom]
  );
  useEffect(
    () => () => {
      trunkMesh?.dispose();
      pineMesh?.dispose();
      oakMesh?.dispose();
      stemMesh?.dispose();
      blossomMesh?.dispose();
    },
    [blossomMesh, oakMesh, pineMesh, stemMesh, trunkMesh]
  );

  const paint = useCallback(() => {
    writeCanopy(pineMesh, proceduralPines, PINE_CLUSTERS, 0, true);
    writeCanopy(oakMesh, proceduralOaks, OAK_CLUSTERS, 0, true);
    writeFlowers(stemMesh, blossomMesh, flowers, 0, true);
    writeTrunks(trunkMesh, proceduralTrees, 0);
  }, [
    blossomMesh,
    flowers,
    oakMesh,
    pineMesh,
    proceduralOaks,
    proceduralPines,
    proceduralTrees,
    stemMesh,
    trunkMesh,
  ]);

  useLayoutEffect(() => {
    paint();
  }, [paint]);

  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    writeCanopy(pineMesh, proceduralPines, PINE_CLUSTERS, time, false);
    writeCanopy(oakMesh, proceduralOaks, OAK_CLUSTERS, time, false);
    writeTrunks(trunkMesh, proceduralTrees, time);
    writeFlowers(stemMesh, blossomMesh, flowers, time, false);
  });

  const dusk = timeOfDay === "dusk";

  return (
    <group name="village-grove">
      <TreeContactShadows
        trees={trees}
        oakHero={Boolean(oakModel)}
        pineHero={Boolean(pineModel)}
      />
      {trunkMesh ? <primitive object={trunkMesh} /> : null}
      {pineMesh ? <primitive object={pineMesh} /> : null}
      {oakMesh ? <primitive object={oakMesh} /> : null}
      {oakModel
        ? oaks.map((tree) => (
            <GlbTree
              key={tree.id}
              tree={tree}
              template={oakModel}
              dusk={dusk}
            />
          ))
        : null}
      {pineModel
        ? pines.map((tree) => (
            <GlbTree
              key={tree.id}
              tree={tree}
              template={pineModel}
              dusk={dusk}
            />
          ))
        : null}
      {stemMesh ? <primitive object={stemMesh} /> : null}
      {blossomMesh ? <primitive object={blossomMesh} /> : null}
    </group>
  );
}

const writeGrass = (
  mesh: THREE.InstancedMesh | null,
  tufts: GrassTuft[],
  time: number,
  paint: boolean
): void => {
  if (!mesh) return;
  for (let index = 0; index < tufts.length; index += 1) {
    const tuft = tufts[index];
    if (!tuft) continue;
    const [leanX, leanZ] = windLean(time, tuft.x, tuft.z, tuft.phase, 0.16);
    scratch.position.set(tuft.x, tuft.y, tuft.z);
    scratch.rotation.set(leanX, tuft.yaw, leanZ);
    scratch.scale.set(tuft.width, tuft.height, tuft.width);
    scratch.updateMatrix();
    mesh.setMatrixAt(index, scratch.matrix);
    if (paint) {
      shadeScratch.copy(MEADOW_PIGMENTS[tuft.pigment] ?? MEADOW_OLIVE);
      mesh.setColorAt(index, shadeScratch);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (paint && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
};

function MeadowGrassTufts({
  tufts,
  geometry,
  material,
}: {
  tufts: GrassTuft[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}) {
  const mesh = useMemo(() => {
    const next = createInstances(geometry, material, tufts.length, false);
    if (next) next.receiveShadow = true;
    return next;
  }, [geometry, material, tufts.length]);
  useEffect(() => () => mesh?.dispose(), [mesh]);

  const paint = useCallback(() => {
    writeGrass(mesh, tufts, 0, true);
  }, [mesh, tufts]);

  useLayoutEffect(() => {
    paint();
  }, [paint]);

  useFrame(({ clock }) => {
    writeGrass(mesh, tufts, clock.elapsedTime, false);
  });

  if (!mesh) return null;
  return (
    <group name="village-grass">
      <primitive object={mesh} />
    </group>
  );
}

const writeReeds = (
  mesh: THREE.InstancedMesh | null,
  reeds: ReedPlacement[],
  time: number,
  paint: boolean
): void => {
  if (!mesh) return;
  for (let index = 0; index < reeds.length; index += 1) {
    const reed = reeds[index];
    if (!reed) continue;
    const [leanX, leanZ] = windLean(time, reed.x, reed.z, reed.phase, 0.12);
    scratch.position.set(reed.x, reed.y, reed.z);
    scratch.rotation.set(leanX, reed.yaw, leanZ);
    scratch.scale.set(reed.scale, reed.height, reed.scale);
    scratch.updateMatrix();
    mesh.setMatrixAt(index, scratch.matrix);
    if (paint) {
      shadeScratch.copy(REED_PIGMENTS[reed.pigment] ?? REED_UMBER);
      mesh.setColorAt(index, shadeScratch);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (paint && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
};

const writeLilies = (
  mesh: THREE.InstancedMesh | null,
  lilies: LilyPlacement[],
  time: number,
  paint: boolean
): void => {
  if (!mesh) return;
  for (let index = 0; index < lilies.length; index += 1) {
    const lily = lilies[index];
    if (!lily) continue;
    const bob = Math.sin(time * 0.7 + lily.phase) * 0.006;
    scratch.position.set(lily.x, WATER_SURFACE_Y + 0.015 + bob, lily.z);
    scratch.rotation.set(0, lily.yaw, 0);
    scratch.scale.set(lily.scale, 1, lily.scale);
    scratch.updateMatrix();
    mesh.setMatrixAt(index, scratch.matrix);
    if (paint) {
      shadeScratch.copy(LILY_PIGMENTS[lily.pigment] ?? LILY_SAGE);
      mesh.setColorAt(index, shadeScratch);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (paint && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
};

function ShoreReedsAndLilies({
  reeds,
  lilies,
  kit,
  reedMaterial,
  lilyMaterial,
}: {
  reeds: ReedPlacement[];
  lilies: LilyPlacement[];
  kit: LifeKit;
  reedMaterial: THREE.Material;
  lilyMaterial: THREE.Material;
}) {
  const reedMesh = useMemo(() => {
    const next = createInstances(kit.reed, reedMaterial, reeds.length, false);
    if (next) next.renderOrder = 2;
    return next;
  }, [kit.reed, reedMaterial, reeds.length]);
  const lilyMesh = useMemo(() => {
    const next = createInstances(kit.lily, lilyMaterial, lilies.length, false);
    if (next) {
      next.renderOrder = 2;
      next.receiveShadow = false;
    }
    return next;
  }, [kit.lily, lilyMaterial, lilies.length]);
  useEffect(
    () => () => {
      reedMesh?.dispose();
      lilyMesh?.dispose();
    },
    [lilyMesh, reedMesh]
  );

  const paint = useCallback(() => {
    writeReeds(reedMesh, reeds, 0, true);
    writeLilies(lilyMesh, lilies, 0, true);
  }, [lilies, lilyMesh, reedMesh, reeds]);

  useLayoutEffect(() => {
    paint();
  }, [paint]);

  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    writeReeds(reedMesh, reeds, time, false);
    writeLilies(lilyMesh, lilies, time, false);
  });

  if (!reedMesh && !lilyMesh) return null;
  return (
    <group name="village-shore-life">
      {reedMesh ? <primitive object={reedMesh} /> : null}
      {lilyMesh ? <primitive object={lilyMesh} /> : null}
    </group>
  );
}

function StorybookBoats({
  boats,
  kit,
  wood,
}: {
  boats: BoatPlacement[];
  kit: LifeKit;
  wood: THREE.Material;
}) {
  const hull = useMemo(
    () => createInstances(kit.boatHull, wood, boats.length, true),
    [boats.length, kit.boatHull, wood]
  );
  const bow = useMemo(
    () => createInstances(kit.boatBow, wood, boats.length, true),
    [boats.length, kit.boatBow, wood]
  );
  const seat = useMemo(
    () => createInstances(kit.boatSeat, wood, boats.length, false),
    [boats.length, kit.boatSeat, wood]
  );
  useEffect(
    () => () => {
      hull?.dispose();
      bow?.dispose();
      seat?.dispose();
    },
    [bow, hull, seat]
  );

  const pose = useCallback(
    (time: number, paint: boolean) => {
      if (!hull || !bow || !seat) return;
      for (let index = 0; index < boats.length; index += 1) {
        const boat = boats[index];
        if (!boat) continue;
        const bob = Math.sin(time * 0.85 + boat.phase) * 0.016;
        const rock = Math.sin(time * 0.65 + boat.phase) * 0.07;
        const pitch = Math.cos(time * 0.5 + boat.phase * 1.3) * 0.045;
        scratch.position.set(boat.x, WATER_SURFACE_Y + bob, boat.z);
        scratch.rotation.set(pitch, boat.yaw, rock);
        scratch.scale.set(1, 1, 1);
        scratch.updateMatrix();
        hull.setMatrixAt(index, scratch.matrix);
        bow.setMatrixAt(index, scratch.matrix);
        seat.setMatrixAt(index, scratch.matrix);
        if (paint) {
          canopyScratch.copy(BOAT_TINT_A).lerp(BOAT_TINT_B, unit(boat.rank));
          hull.setColorAt(index, canopyScratch);
          bow.setColorAt(index, canopyScratch);
          seat.setColorAt(index, canopyScratch);
        }
      }
      hull.instanceMatrix.needsUpdate = true;
      bow.instanceMatrix.needsUpdate = true;
      seat.instanceMatrix.needsUpdate = true;
      if (paint) {
        if (hull.instanceColor) hull.instanceColor.needsUpdate = true;
        if (bow.instanceColor) bow.instanceColor.needsUpdate = true;
        if (seat.instanceColor) seat.instanceColor.needsUpdate = true;
      }
    },
    [boats, bow, hull, seat]
  );

  useLayoutEffect(() => {
    pose(0, true);
  }, [pose]);

  useFrame(({ clock }) => {
    pose(clock.elapsedTime, false);
  });

  if (!hull || !bow || !seat) return null;
  return (
    <group name="village-boats">
      <primitive object={hull} />
      <primitive object={bow} />
      <primitive object={seat} />
    </group>
  );
}

function StorybookBirds({
  birds,
  kit,
  body,
  wing,
}: {
  birds: BirdSpec[];
  kit: LifeKit;
  body: THREE.Material;
  wing: THREE.Material;
}) {
  const bodies = useMemo(
    () => createInstances(kit.birdBody, body, birds.length, false),
    [birds.length, body, kit.birdBody]
  );
  const left = useMemo(
    () => createInstances(kit.birdWing, wing, birds.length, false),
    [birds.length, kit.birdWing, wing]
  );
  const right = useMemo(
    () => createInstances(kit.birdWing, wing, birds.length, false),
    [birds.length, kit.birdWing, wing]
  );
  useEffect(
    () => () => {
      bodies?.dispose();
      left?.dispose();
      right?.dispose();
    },
    [bodies, left, right]
  );

  const pose = useCallback(
    (time: number) => {
      if (!bodies || !left || !right) return;
      for (let index = 0; index < birds.length; index += 1) {
        const bird = birds[index];
        if (!bird) continue;
        const angle = time * bird.speed + bird.phase;
        const x = Math.cos(angle) * bird.radius;
        const z = Math.sin(angle) * bird.radius;
        const y = bird.height + Math.sin(time * 0.33 + bird.phase) * 0.16;
        const heading = Math.atan2(-Math.sin(angle), Math.cos(angle));
        const flap = Math.sin(time * bird.flap + bird.phase);
        scratch.position.set(x, y, z);
        scratch.rotation.set(flap * 0.05, heading, Math.cos(angle) * 0.06);
        scratch.scale.set(1, 1, 1);
        scratch.updateMatrix();
        scratchInner.position.set(0, 0, 0);
        scratchInner.rotation.set(0, 0, 0);
        scratchInner.scale.set(
          bird.scale * 0.04,
          bird.scale * 0.018,
          bird.scale * 0.058
        );
        scratchInner.updateMatrix();
        scratchMatrix.multiplyMatrices(scratch.matrix, scratchInner.matrix);
        bodies.setMatrixAt(index, scratchMatrix);
        const lift = 0.42 + flap * 0.5;
        const half = 0.055 * bird.scale;
        const poseWing = (side: 1 | -1, mesh: THREE.InstancedMesh) => {
          const rz = side === 1 ? lift : Math.PI - lift;
          scratchPart.position.set(Math.cos(rz) * half, Math.sin(rz) * half, 0);
          scratchPart.rotation.set(0, 0, rz);
          scratchPart.scale.set(bird.scale, bird.scale, bird.scale);
          scratchPart.updateMatrix();
          composed.multiplyMatrices(scratch.matrix, scratchPart.matrix);
          mesh.setMatrixAt(index, composed);
        };
        poseWing(1, left);
        poseWing(-1, right);
      }
      bodies.instanceMatrix.needsUpdate = true;
      left.instanceMatrix.needsUpdate = true;
      right.instanceMatrix.needsUpdate = true;
    },
    [birds, bodies, left, right]
  );

  useLayoutEffect(() => {
    pose(0);
  }, [pose]);

  useFrame(({ clock }) => {
    pose(clock.elapsedTime);
  });

  if (!bodies || !left || !right) return null;
  return (
    <group name="village-birds">
      <primitive object={bodies} />
      <primitive object={left} />
      <primitive object={right} />
    </group>
  );
}

interface CartPose {
  root: THREE.Group;
  left: THREE.Group;
  right: THREE.Group;
  cargo: THREE.Group;
  spin: number;
  lastX: number;
  lastZ: number;
}

interface VillagerPose {
  root: THREE.Group;
  body: THREE.Group;
  lantern: THREE.Group | null;
  cart: CartPose | null;
}

interface CartMaterials {
  wood: THREE.Material;
  iron: THREE.Material;
  sack: THREE.Material;
  pumpkin: THREE.Material;
  crate: THREE.Material;
  stem: THREE.Material;
}

type CartLoad = "sacks" | "pumpkins" | "crates";

/**
 * Cargo in the cart, or an outbound delivery that is not a scenic stroll.
 * Returning walkers and empty strolls stay on foot.
 */
const isCargoBearing = (agent: LifeAgent): boolean => {
  const record = agent as LifeAgent & { carrying?: unknown };
  if (record.carrying) return true;
  if (agent.cargo === "coins" || agent.cargo === "ammo") return true;
  if (agent.returning || agent.path.length <= 1) return false;
  if (agent.homeId.startsWith("scenic:") || agent.targetId.startsWith("stroll:")) {
    return false;
  }
  return true;
};

/** Stable ~40% of cargo-bearing villagers, keyed only by villager id. */
const pushesHandcart = (agent: LifeAgent): boolean =>
  isCargoBearing(agent) && unit(hash32(agent.id)) < CART_SHARE;

const cartLoadKind = (id: string): CartLoad => {
  const roll = hash32(`${id}:load`) % 3;
  if (roll === 0) return "sacks";
  if (roll === 1) return "pumpkins";
  return "crates";
};

function Handcart({
  kit,
  materials,
  load,
  shadow,
  rootRef,
  leftRef,
  rightRef,
  cargoRef,
}: {
  kit: LifeKit;
  materials: CartMaterials;
  load: CartLoad;
  shadow: THREE.Material;
  rootRef: MutableRefObject<THREE.Group | null>;
  leftRef: MutableRefObject<THREE.Group | null>;
  rightRef: MutableRefObject<THREE.Group | null>;
  cargoRef: MutableRefObject<THREE.Group | null>;
}) {
  const wheel = (side: -1 | 1, ref: MutableRefObject<THREE.Group | null>) => (
    <group
      ref={ref}
      position={[side * 0.108, CART_WHEEL_RADIUS, CART_AHEAD_Z]}
    >
      <mesh
        geometry={kit.cartWheel}
        material={materials.wood}
        castShadow
        raycast={ignoreRaycast}
      />
      <mesh
        geometry={kit.cartRim}
        material={materials.iron}
        raycast={ignoreRaycast}
      />
    </group>
  );

  return (
    <group ref={rootRef} name="handcart">
      <mesh
        geometry={kit.shadow}
        material={shadow}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.012, CART_AHEAD_Z]}
        scale={0.16}
        raycast={ignoreRaycast}
      />
      <mesh
        geometry={kit.cartBed}
        material={materials.wood}
        position={[0, CART_BED_Y, CART_AHEAD_Z]}
        castShadow
        raycast={ignoreRaycast}
      />
      <mesh
        geometry={kit.cartRail}
        material={materials.wood}
        position={[-0.093, 0.112, CART_AHEAD_Z]}
        castShadow
        raycast={ignoreRaycast}
      />
      <mesh
        geometry={kit.cartRail}
        material={materials.wood}
        position={[0.093, 0.112, CART_AHEAD_Z]}
        castShadow
        raycast={ignoreRaycast}
      />
      <mesh
        geometry={kit.cartHandle}
        material={materials.wood}
        position={[-0.074, 0.118, 0.12]}
        rotation={[0.32, 0, 0]}
        castShadow
        raycast={ignoreRaycast}
      />
      <mesh
        geometry={kit.cartHandle}
        material={materials.wood}
        position={[0.074, 0.118, 0.12]}
        rotation={[0.32, 0, 0]}
        castShadow
        raycast={ignoreRaycast}
      />
      {wheel(-1, leftRef)}
      {wheel(1, rightRef)}
      <group ref={cargoRef} position={[0, CART_CARGO_Y, CART_AHEAD_Z]}>
        {load === "sacks" ? (
          <>
            <mesh
              geometry={kit.cartSack}
              material={materials.sack}
              position={[-0.03, 0.012, -0.02]}
              scale={[1, 0.7, 1.08]}
              raycast={ignoreRaycast}
            />
            <mesh
              geometry={kit.cartSack}
              material={materials.sack}
              position={[0.034, 0.01, 0.028]}
              scale={[0.92, 0.66, 1]}
              raycast={ignoreRaycast}
            />
            <mesh
              geometry={kit.cartSack}
              material={materials.sack}
              position={[0.002, 0.046, 0.004]}
              scale={[0.74, 0.58, 0.82]}
              raycast={ignoreRaycast}
            />
          </>
        ) : null}
        {load === "pumpkins" ? (
          <>
            <mesh
              geometry={kit.cartPumpkin}
              material={materials.pumpkin}
              position={[-0.032, 0.01, -0.01]}
              raycast={ignoreRaycast}
            />
            <mesh
              geometry={kit.cartPumpkin}
              material={materials.pumpkin}
              position={[0.034, 0.008, 0.02]}
              scale={0.86}
              raycast={ignoreRaycast}
            />
            <mesh
              geometry={kit.cartPumpkin}
              material={materials.pumpkin}
              position={[0, 0.042, 0.004]}
              scale={0.72}
              raycast={ignoreRaycast}
            />
            <mesh
              geometry={kit.cartStem}
              material={materials.stem}
              position={[-0.032, 0.046, -0.01]}
              raycast={ignoreRaycast}
            />
            <mesh
              geometry={kit.cartStem}
              material={materials.stem}
              position={[0.034, 0.04, 0.02]}
              scale={0.8}
              raycast={ignoreRaycast}
            />
          </>
        ) : null}
        {load === "crates" ? (
          <>
            <mesh
              geometry={kit.cartCrate}
              material={materials.crate}
              position={[-0.034, 0.008, -0.02]}
              raycast={ignoreRaycast}
            />
            <mesh
              geometry={kit.cartCrate}
              material={materials.crate}
              position={[0.036, 0.008, 0.022]}
              raycast={ignoreRaycast}
            />
            <mesh
              geometry={kit.cartCrate}
              material={materials.crate}
              position={[0, 0.056, 0]}
              scale={0.86}
              raycast={ignoreRaycast}
            />
          </>
        ) : null}
      </group>
    </group>
  );
}

function Villager({
  agent,
  kit,
  legs,
  head,
  eyes,
  shadow,
  scarf,
  lantern,
  lanternGlow,
  showLantern,
  coinCargo,
  ammoCargo,
  cartMaterials,
  groundY,
  register,
}: {
  agent: LifeAgent;
  kit: LifeKit;
  legs: THREE.Material;
  head: THREE.Material;
  eyes: THREE.Material;
  shadow: THREE.Material;
  scarf: THREE.Material;
  lantern: THREE.Material;
  lanternGlow: THREE.Material;
  showLantern: boolean;
  coinCargo: THREE.Material;
  ammoCargo: THREE.Material;
  cartMaterials: CartMaterials;
  groundY: number;
  register: (id: string, pose: VillagerPose | null) => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const lanternRef = useRef<THREE.Group>(null);
  const cartRootRef = useRef<THREE.Group>(null);
  const cartLeftRef = useRef<THREE.Group>(null);
  const cartRightRef = useRef<THREE.Group>(null);
  const cartCargoRef = useRef<THREE.Group>(null);
  const withCart = pushesHandcart(agent);
  const load = cartLoadKind(agent.id);
  const cloak = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({
      color: applyPartColorJitter(
        VILLAGE_COLOR_SPECS[agent.color].villagerHex,
        agent.id
      ),
      roughness: 0.78,
    });
    return applyStorybookWatercolor(material, {
      cacheKey: "storybook-cloak",
      inkRimStrength: 0.4,
      pigmentPooling: 0.36,
      warmCoolShift: 0.24,
      grainStrength: 0.18,
    });
  }, [agent.color, agent.id]);
  useEffect(() => () => cloak.dispose(), [cloak]);
  useLayoutEffect(() => {
    const root = rootRef.current;
    const body = bodyRef.current;
    if (!root || !body) return;
    const cartRoot = cartRootRef.current;
    const cartLeft = cartLeftRef.current;
    const cartRight = cartRightRef.current;
    const cartCargo = cartCargoRef.current;
    register(agent.id, {
      root,
      body,
      lantern: showLantern ? lanternRef.current : null,
      cart:
        cartRoot && cartLeft && cartRight && cartCargo
          ? {
              root: cartRoot,
              left: cartLeft,
              right: cartRight,
              cargo: cartCargo,
              spin: 0,
              lastX: Number.NaN,
              lastZ: Number.NaN,
            }
          : null,
    });
    return () => register(agent.id, null);
  }, [agent.id, register, showLantern, withCart]);
  const bob = Math.abs(Math.sin(agent.bobPhase)) * GENTLE_BOB;
  const [laneX, laneZ] = villagerLaneXZ(agent);

  return (
    <group
      ref={rootRef}
      position={[laneX, groundY, laneZ]}
      rotation={[0, agent.heading, 0]}
    >
      <mesh
        geometry={kit.shadow}
        material={shadow}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.014, 0]}
        scale={0.145}
        raycast={ignoreRaycast}
      />
      <group ref={bodyRef} position={[0, bob, 0]} scale={[1.38, 1.38, 1.38]}>
        <mesh geometry={kit.leg} material={legs} position={[-0.028, 0.05, 0]} />
        <mesh geometry={kit.leg} material={legs} position={[0.028, 0.05, 0]} />
        <mesh
          geometry={kit.cloak}
          material={cloak}
          position={[0, 0.15, 0]}
          scale={[1.06, 1.02, 0.96]}
          castShadow
        />
        <mesh
          geometry={kit.scarf}
          material={scarf}
          position={[0, 0.205, 0.012]}
          rotation={[0.55, 0.2, 0]}
          scale={[1, 0.72, 1]}
        />
        <mesh
          geometry={kit.head}
          material={cloak}
          position={[0, 0.286, -0.012]}
          scale={[1.12, 0.42, 1.02]}
        />
        <mesh
          geometry={kit.brim}
          material={cloak}
          position={[0, 0.274, -0.028]}
        />
        <mesh geometry={kit.head} material={head} position={[0, 0.25, 0.012]} />
        <mesh
          geometry={kit.eye}
          material={eyes}
          position={[-0.016, 0.256, 0.048]}
        />
        <mesh
          geometry={kit.eye}
          material={eyes}
          position={[0.016, 0.256, 0.048]}
        />
        {showLantern ? (
          <group ref={lanternRef} position={[0.068, 0.108, 0.028]}>
            <mesh
              geometry={kit.leg}
              material={lantern}
              position={[0, 0.03, 0]}
              scale={[0.28, 0.32, 0.28]}
            />
            <mesh geometry={kit.lantern} material={lantern} scale={1.25} />
            <mesh
              geometry={kit.lantern}
              material={lanternGlow}
              scale={2.15}
              raycast={ignoreRaycast}
            />
          </group>
        ) : null}
        {agent.cargo === "coins" && !withCart ? (
          <mesh
            geometry={kit.sphere}
            material={coinCargo}
            position={[0, 0.14, 0.08]}
            scale={0.032}
            raycast={ignoreRaycast}
          />
        ) : null}
        {agent.cargo === "ammo" && !withCart ? (
          <mesh
            geometry={kit.sphere}
            material={ammoCargo}
            position={[0, 0.14, 0.08]}
            scale={0.036}
            raycast={ignoreRaycast}
          />
        ) : null}
      </group>
      {withCart ? (
        <Handcart
          kit={kit}
          materials={cartMaterials}
          load={load}
          shadow={shadow}
          rootRef={cartRootRef}
          leftRef={cartLeftRef}
          rightRef={cartRightRef}
          cargoRef={cartCargoRef}
        />
      ) : null}
    </group>
  );
}

function DemandPips({
  building,
  world,
  pins,
  color,
  kit,
  pipMaterial,
  ringMaterial,
}: {
  building: VillageBuilding;
  world: VillageWorld;
  pins: number;
  color: VillageColorId;
  kit: LifeKit;
  pipMaterial: THREE.Material;
  ringMaterial: THREE.Material;
}) {
  const count = Math.min(6, Math.max(1, Math.floor(pins)));
  const nodes = useRef<Array<THREE.Group | null>>([]);
  const [x, z] = gridToWorldXZ(
    building.gx,
    building.gz,
    world.width,
    world.height
  );
  const baseY =
    elevationToWorldY(getTileAt(world, building.gx, building.gz).elevation) +
    villageBuildingRoofPeak(building) +
    0.22;

  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    for (let index = 0; index < count; index += 1) {
      const node = nodes.current[index];
      if (!node) continue;
      const t = count <= 1 ? 0 : index / (count - 1) - 0.5;
      node.position.y =
        baseY +
        Math.cos(t * 2.2) * 0.045 +
        Math.sin(time * 2.3 + index * 0.55) * 0.032;
    }
  });

  return (
    <group position={[x, 0, z]} raycast={ignoreRaycast}>
      {Array.from({ length: count }, (_, index) => {
        const t = count <= 1 ? 0 : index / (count - 1) - 0.5;
        const span = Math.min(0.78, 0.13 * count);
        return (
          <group
            key={`${color}:${index}`}
            ref={(node) => {
              nodes.current[index] = node;
            }}
            position={[t * span, baseY + Math.cos(t * 2.2) * 0.045, 0]}
          >
            <mesh geometry={kit.pip} material={pipMaterial} />
            <mesh
              geometry={kit.pipRing}
              material={ringMaterial}
              rotation={[Math.PI / 2, 0, 0]}
            />
          </group>
        );
      })}
    </group>
  );
}

const DELIVERY_POP_SEC = 1.8;
const DELIVERY_RISE = 0.55;

const CARDINAL_STEPS = [
  { dx: 0, dz: -1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: -1, dz: 0 },
] as const;

const deliveryPopupStyle = (
  harmony: boolean,
  plaza: boolean,
  cargo?: "coins" | "ammo"
): { key: string; label: string; ink: string; stroke: string } => {
  if (cargo === "ammo") {
    return { key: "ammo", label: "⚡ +1", ink: "#ffd27a", stroke: "#8a4a12" };
  }
  if (harmony && plaza) {
    return { key: "bright", label: "+3 ★★", ink: "#ffe08a", stroke: "#8a5a12" };
  }
  if (harmony || plaza) {
    return { key: "gold", label: "+2 ★", ink: "#e2b15a", stroke: "#6a4214" };
  }
  return { key: "cream", label: "+1", ink: "#f6f0e4", stroke: "#6b4a32" };
};

const paintDeliveryTexture = (
  label: string,
  ink: string,
  stroke: string
): THREE.CanvasTexture | null => {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  let size = 68;
  context.font = `700 ${size}px ui-sans-serif, system-ui, sans-serif`;
  while (size > 40 && context.measureText(label).width > canvas.width - 28) {
    size -= 4;
    context.font = `700 ${size}px ui-sans-serif, system-ui, sans-serif`;
  }
  context.lineWidth = 8;
  context.strokeStyle = stroke;
  context.strokeText(label, canvas.width / 2, canvas.height / 2);
  context.fillStyle = ink;
  context.fillText(label, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
};

const paintJamBadge = (): THREE.CanvasTexture | null => {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 220;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.clearRect(0, 0, canvas.width, canvas.height);
  const pad = 12;
  const x = pad;
  const y = pad;
  const width = canvas.width - pad * 2;
  const height = canvas.height - pad * 2;
  const radius = height / 2;
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
  context.fillStyle = "#f0a43a";
  context.fill();
  context.lineWidth = 12;
  context.strokeStyle = "#8a5414";
  context.stroke();
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "700 104px ui-sans-serif, system-ui, sans-serif";
  context.lineWidth = 10;
  context.strokeStyle = "#6a3c10";
  context.strokeText("! Jam", canvas.width / 2, canvas.height / 2 + 4);
  context.fillStyle = "#fff6e4";
  context.fillText("! Jam", canvas.width / 2, canvas.height / 2 + 4);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
};

const useJamTexture = (): THREE.CanvasTexture | null => {
  const texture = useMemo(() => paintJamBadge(), []);
  useEffect(() => () => texture?.dispose(), [texture]);
  return texture;
};

const useDeliveryTextures = (): Map<string, THREE.CanvasTexture> => {
  const textures = useMemo(() => {
    const map = new Map<string, THREE.CanvasTexture>();
    const styles = [
      deliveryPopupStyle(false, false),
      deliveryPopupStyle(true, false),
      deliveryPopupStyle(true, true),
      deliveryPopupStyle(false, false, "ammo"),
    ];
    for (const style of styles) {
      const texture = paintDeliveryTexture(
        style.label,
        style.ink,
        style.stroke
      );
      if (texture) map.set(style.key, texture);
    }
    return map;
  }, []);
  useEffect(() => {
    return () => {
      for (const texture of textures.values()) texture.dispose();
    };
  }, [textures]);
  return textures;
};

const buildingTouchesPath = (
  world: VillageWorld,
  gx: number,
  gz: number
): boolean => {
  if (getTileAt(world, gx, gz).hasPath) return true;
  for (const step of CARDINAL_STEPS) {
    const nx = gx + step.dx;
    const nz = gz + step.dz;
    if (!isInVillageBounds(nx, nz, world.width, world.height)) continue;
    if (getTileAt(world, nx, nz).hasPath) return true;
  }
  return false;
};

const deliveryAnchorY = (
  world: VillageWorld,
  gx: number,
  gz: number
): number => {
  const building = getBuildingAt(world, gx, gz);
  const lift = building ? villageBuildingRoofPeak(building) : 1.15;
  return elevationToWorldY(getTileAt(world, gx, gz).elevation) + lift;
};

function DeliveryFloater({
  gx,
  gz,
  at,
  texture,
  world,
  simStateRef,
  fallbackSim,
}: {
  gx: number;
  gz: number;
  at: number;
  texture: THREE.Texture;
  world: VillageWorld;
  simStateRef?: MutableRefObject<VillageSimState>;
  fallbackSim: MutableRefObject<VillageSimState>;
}) {
  const sprite = useRef<THREE.Sprite>(null);
  const [x, z] = gridToWorldXZ(gx, gz, world.width, world.height);
  const anchorY = deliveryAnchorY(world, gx, gz);

  const place = useCallback(() => {
    const node = sprite.current;
    if (!node) return;
    const elapsed = (simStateRef ?? fallbackSim).current.elapsed;
    const age = Math.min(1, Math.max(0, elapsed - at) / DELIVERY_POP_SEC);
    node.position.y = anchorY + age * DELIVERY_RISE;
    const material = node.material;
    if (material instanceof THREE.SpriteMaterial) material.opacity = 1 - age;
  }, [anchorY, at, fallbackSim, simStateRef]);

  useLayoutEffect(() => {
    const node = sprite.current;
    if (node) node.center.set(0.5, 0);
    place();
  }, [place]);

  useFrame(() => {
    place();
  });

  return (
    <sprite
      ref={sprite}
      position={[x, anchorY, z]}
      scale={[0.98, 0.4, 1]}
      raycast={ignoreRaycast}
    >
      <spriteMaterial
        map={texture}
        transparent
        depthWrite={false}
        toneMapped={false}
      />
    </sprite>
  );
}

function TowerAmmoRing({
  tower,
  world,
  ammo,
  cap,
  geometry,
  loadedMaterial,
  emptyMaterial,
}: {
  tower: VillageBuilding;
  world: VillageWorld;
  ammo: number;
  cap: number;
  geometry: THREE.BufferGeometry;
  loadedMaterial: THREE.Material;
  emptyMaterial: THREE.Material;
}) {
  const group = useRef<THREE.Group>(null);
  const [x, z] = gridToWorldXZ(tower.gx, tower.gz, world.width, world.height);
  const anchorY =
    elevationToWorldY(getTileAt(world, tower.gx, tower.gz).elevation) +
    villageBuildingRoofPeak(tower) +
    0.14;

  useFrame(({ clock }) => {
    const node = group.current;
    if (!node) return;
    node.rotation.y = clock.elapsedTime * 0.55;
  });

  if (cap <= 0) return null;

  return (
    <group ref={group} position={[x, anchorY, z]} raycast={ignoreRaycast}>
      {Array.from({ length: cap }, (_, index) => {
        const angle = (index / cap) * Math.PI * 2;
        const loaded = index < ammo;
        return (
          <mesh
            key={index}
            geometry={geometry}
            material={loaded ? loadedMaterial : emptyMaterial}
            position={[Math.cos(angle) * 0.24, 0, Math.sin(angle) * 0.24]}
            raycast={ignoreRaycast}
          />
        );
      })}
    </group>
  );
}

function UnlinkedRing({
  gx,
  gz,
  y,
  footprint,
  geometry,
}: {
  gx: number;
  gz: number;
  y: number;
  footprint: number;
  geometry: THREE.BufferGeometry;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#e8926a",
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    []
  );
  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock }) => {
    const pulse =
      0.5 + 0.5 * Math.sin(clock.elapsedTime * 1.7 + gx * 0.5 + gz * 0.35);
    if (mesh.current)
      mesh.current.scale.setScalar(footprint * (0.96 + pulse * 0.08));
    material.opacity = 0.22 + pulse * 0.28;
  });

  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={material}
      position={[0, y, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      scale={footprint}
      raycast={ignoreRaycast}
    />
  );
}

function JamMarker({
  y,
  phase,
  texture,
}: {
  y: number;
  phase: number;
  texture: THREE.Texture;
}) {
  const sprite = useRef<THREE.Sprite>(null);
  const floatY = y + 0.72;

  useFrame(({ clock }) => {
    const node = sprite.current;
    if (!node) return;
    node.position.y = floatY + Math.sin(clock.elapsedTime * 2.6 + phase) * 0.055;
  });

  return (
    <sprite
      ref={sprite}
      position={[0, floatY, 0]}
      scale={[1.05, 0.45, 1]}
      raycast={ignoreRaycast}
    >
      <spriteMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

function BottleneckHalo({
  gx,
  gz,
  y,
  geometry,
}: {
  gx: number;
  gz: number;
  y: number;
  geometry: THREE.BufferGeometry;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ffbe5c",
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    []
  );
  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock }) => {
    const pulse =
      0.5 + 0.5 * Math.sin(clock.elapsedTime * 2.8 + gx * 0.65 + gz * 0.4);
    if (mesh.current) mesh.current.scale.setScalar(0.9 + pulse * 0.22);
    material.opacity = 0.26 + pulse * 0.42;
  });

  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={material}
      position={[0, y, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      raycast={ignoreRaycast}
    />
  );
}

/** Flat illustrated sparkle, about 0.08 world units from center to tip. */
const createSparkleGeometry = (): THREE.ShapeGeometry => {
  const shape = new THREE.Shape();
  const outer = 0.08;
  const inner = 0.026;
  for (let point = 0; point < 8; point += 1) {
    const radius = point % 2 === 0 ? outer : inner;
    const angle = (point / 8) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (point === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape, 1);
  geometry.computeVertexNormals();
  return geometry;
};

/** Flat illustrated heart. The lobes sit inside a ~0.08 world radius. */
const createHeartGeometry = (): THREE.ShapeGeometry => {
  const shape = new THREE.Shape();
  const radius = 0.07;
  shape.moveTo(0, -0.72 * radius);
  shape.bezierCurveTo(
    0.2 * radius,
    -0.95 * radius,
    1.15 * radius,
    -0.32 * radius,
    1.02 * radius,
    0.18 * radius
  );
  shape.bezierCurveTo(
    0.92 * radius,
    0.58 * radius,
    0.42 * radius,
    0.74 * radius,
    0,
    0.36 * radius
  );
  shape.bezierCurveTo(
    -0.42 * radius,
    0.74 * radius,
    -0.92 * radius,
    0.58 * radius,
    -1.02 * radius,
    0.18 * radius
  );
  shape.bezierCurveTo(
    -1.15 * radius,
    -0.32 * radius,
    -0.2 * radius,
    -0.95 * radius,
    0,
    -0.72 * radius
  );
  const geometry = new THREE.ShapeGeometry(shape, 12);
  geometry.computeVertexNormals();
  return geometry;
};

const CHARM_POOL = 5;
const CHARM_COOLDOWN = 7.2;

interface CharmSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  active: boolean;
  born: number;
  x: number;
  y: number;
  z: number;
  kind: "sparkle" | "heart";
  phase: number;
  agentId: string;
}

interface AgentBeat {
  x: number;
  z: number;
  still: number;
  lastCharm: number;
  tile: string;
  greeted: boolean;
}

/**
 * Tiny rising charms. A rose heart marks a finished delivery. A gold sparkle
 * marks a brief pause on a plaza or crossing. Both fade within CHARM_LIFE.
 */
function LivingMoments({
  world,
  field,
  bridges,
  simRef,
}: {
  world: VillageWorld;
  field: VillageField | undefined;
  bridges: Map<string, number>;
  simRef: MutableRefObject<VillageSimState>;
}) {
  const anchor = useRef<THREE.Group>(null);
  const assets = useMemo(() => {
    const sparkle = createSparkleGeometry();
    const heart = createHeartGeometry();
    const slots: CharmSlot[] = [];
    for (let index = 0; index < CHARM_POOL; index += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: "#f7d070",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: true,
      });
      const mesh = new THREE.Mesh(sparkle, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.raycast = ignoreRaycast;
      slots.push({
        mesh,
        material,
        active: false,
        born: 0,
        x: 0,
        y: 0,
        z: 0,
        kind: "sparkle",
        phase: index,
        agentId: "",
      });
    }
    return { sparkle, heart, slots };
  }, []);

  useLayoutEffect(() => {
    const root = anchor.current;
    if (root) {
      for (const slot of assets.slots) root.add(slot.mesh);
    }
    return () => {
      if (root) {
        for (const slot of assets.slots) root.remove(slot.mesh);
      }
      assets.sparkle.dispose();
      assets.heart.dispose();
      for (const slot of assets.slots) slot.material.dispose();
    };
  }, [assets]);

  const seenDeliveries = useRef(new Set<string>());
  const primed = useRef(false);
  const beats = useRef(new Map<string, AgentBeat>());

  useFrame(({ clock, camera }, delta) => {
    const time = clock.elapsedTime;
    const dt = Math.min(0.05, Math.max(0, delta));
    const sim = simRef.current;
    const agents = sim.agents;

    const release = (slot: CharmSlot) => {
      slot.active = false;
      slot.agentId = "";
      slot.mesh.visible = false;
      slot.material.opacity = 0;
    };

    const claim = (kind: "sparkle" | "heart"): CharmSlot | null => {
      const free = assets.slots.find((slot) => !slot.active);
      if (free) return free;
      if (kind !== "heart") return null;
      let oldest: CharmSlot | null = null;
      for (const slot of assets.slots) {
        if (slot.kind !== "sparkle" || !slot.active) continue;
        if (!oldest || slot.born < oldest.born) oldest = slot;
      }
      return oldest;
    };

    const spawn = (
      agentId: string,
      x: number,
      y: number,
      z: number,
      kind: "sparkle" | "heart"
    ): boolean => {
      if (assets.slots.some((slot) => slot.active && slot.agentId === agentId)) {
        return false;
      }
      const slot = claim(kind);
      if (!slot) return false;
      slot.active = true;
      slot.born = time;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.kind = kind;
      slot.agentId = agentId;
      slot.phase = unit(hash32(`${agentId}:charm`)) * Math.PI * 2;
      slot.mesh.geometry = kind === "heart" ? assets.heart : assets.sparkle;
      slot.material.color.set(kind === "heart" ? "#e28b78" : "#f7d070");
      slot.mesh.visible = true;
      return true;
    };

    const deliveries = sim.recentDeliveries ?? [];
    if (!primed.current) {
      for (const event of deliveries) seenDeliveries.current.add(event.id);
      primed.current = true;
    } else {
      for (const event of deliveries) {
        if (seenDeliveries.current.has(event.id)) continue;
        seenDeliveries.current.add(event.id);
        const carrier = agents.find((agent) =>
          event.id.startsWith(`delivery-${agent.id}-`)
        );
        if (carrier) {
          const [x, z] = villagerLaneXZ(carrier);
          spawn(
            carrier.id,
            x,
            villagerDisplayY(carrier, world, field, bridges) + 0.4,
            z,
            "heart"
          );
          continue;
        }
        if (!isInVillageBounds(event.gx, event.gz, world.width, world.height)) {
          continue;
        }
        const [x, z] = gridToWorldXZ(
          event.gx,
          event.gz,
          world.width,
          world.height
        );
        spawn(
          event.id,
          x,
          elevationToWorldY(getTileAt(world, event.gx, event.gz).elevation) +
            0.55,
          z,
          "heart"
        );
      }
      if (seenDeliveries.current.size > 48) {
        const live = new Set(deliveries.map((event) => event.id));
        for (const id of seenDeliveries.current) {
          if (!live.has(id)) seenDeliveries.current.delete(id);
        }
      }
    }

    const present = new Set<string>();
    for (const agent of agents) {
      present.add(agent.id);
      const cell = worldXZToGrid(
        agent.worldX,
        agent.worldZ,
        world.width,
        world.height
      );
      const key = cell ? tileKey(cell.gx, cell.gz) : "";
      const junction = cell ? isPlazaTile(world, cell.gx, cell.gz) : false;
      const prev = beats.current.get(agent.id);
      if (!prev) {
        beats.current.set(agent.id, {
          x: agent.worldX,
          z: agent.worldZ,
          still: 0,
          lastCharm: time,
          tile: key,
          greeted: true,
        });
        continue;
      }
      const moved = Math.hypot(agent.worldX - prev.x, agent.worldZ - prev.z);
      const still = junction && moved < 0.01 ? prev.still + dt : 0;
      let greeted = key === prev.tile ? prev.greeted : false;
      const entered = junction && key !== prev.tile;
      const eligible = unit(hash32(`${agent.id}:${key}:pause`)) < 0.42;
      if (junction && !greeted && (entered || still > 0.32)) {
        if (!eligible) {
          greeted = true;
        } else if (time - prev.lastCharm > CHARM_COOLDOWN) {
          const [x, z] = villagerLaneXZ(agent);
          const sparked = spawn(
            agent.id,
            x,
            villagerDisplayY(agent, world, field, bridges) + 0.4,
            z,
            "sparkle"
          );
          if (sparked) {
            greeted = true;
            prev.lastCharm = time;
          }
        }
      }
      prev.x = agent.worldX;
      prev.z = agent.worldZ;
      prev.still = still;
      prev.tile = key;
      prev.greeted = greeted;
    }
    for (const id of beats.current.keys()) {
      if (!present.has(id)) beats.current.delete(id);
    }

    for (const slot of assets.slots) {
      if (!slot.active) continue;
      const age = (time - slot.born) / CHARM_LIFE;
      if (age >= 1) {
        release(slot);
        continue;
      }
      const fade = Math.sin(Math.PI * age);
      slot.mesh.position.set(slot.x, slot.y + age * CHARM_RISE, slot.z);
      slot.mesh.lookAt(camera.position);
      const spin =
        slot.kind === "sparkle"
          ? time * 0.65
          : Math.sin(time * 1.3 + slot.phase) * 0.15;
      slot.mesh.rotateZ(spin);
      slot.material.opacity = fade * 0.9;
      slot.mesh.scale.setScalar(0.9 + fade * 0.16);
    }
  });

  return <group ref={anchor} name="village-charms" raycast={ignoreRaycast} />;
}

export interface VillageLifeProps {
  painted?:boolean;
  world: VillageWorld;
  simState: VillageSimState;
  timeOfDay: VillageTimeOfDay;
  /** When set, villagers sample this every frame instead of waiting for React. */
  simStateRef?: MutableRefObject<VillageSimState>;
  /** Sculpted ground. Trees, flowers, grass, and walkers hug it; bridge decks stay put. */
  field?: VillageField;
}

export function VillageLife({
  painted=false,
  world,
  simState,
  timeOfDay,
  simStateRef,
  field,
}: VillageLifeProps) {
  const kit = useLifeKit();
  const deliveryTextures = useDeliveryTextures();
  const jamTexture = useJamTexture();
  const villagerNodes = useRef(new Map<string, VillagerPose>());
  const heldSim = useRef(simState);
  heldSim.current = simState;
  const registerVillager = useCallback(
    (id: string, pose: VillagerPose | null) => {
      if (pose) villagerNodes.current.set(id, pose);
      else villagerNodes.current.delete(id);
    },
    []
  );

  const features = useMemo(() => deriveVillageFeatures(world), [world]);
  const nature = useMemo(() => {
    const placed = collectNature(world);
    if (!field) return placed;
    const hug = (x: number, z: number, fallback: number): number => {
      const y = field.sampleHeight(x, z);
      return Number.isFinite(y) ? y : fallback;
    };
    return {
      trees: placed.trees.map((tree) => ({
        ...tree,
        y: hug(tree.x, tree.z, tree.y),
      })),
      flowers: placed.flowers.map((flower) => ({
        ...flower,
        y: hug(flower.x, flower.z, flower.y),
      })),
    };
  }, [field, world]);
  const grassTufts = useMemo(
    () => collectGrass(world, field, features, nature.trees),
    [features, field, nature.trees, world]
  );
  const shoreLife = useMemo(
    () => collectShoreLife(world, features, field),
    [features, field, world]
  );
  const boats = useMemo(
    () => collectBoats(world, features.shorelines, field),
    [features.shorelines, field, world]
  );
  const birds = useMemo(() => flockFor(world.seed), [world.seed]);

  const wood = getSurfaceTexture("wood");
  const trunk = useStoryMaterial(
    "#8d5e3c",
    0.84,
    "storybook-trunk",
    0.36,
    0.3,
    0.16,
    0.2,
    wood,
    0
  );
  const stem = useStoryMaterial(
    "#7d8f55",
    0.82,
    "storybook-stem",
    0.28,
    0.34,
    0.18,
    0.16
  );
  const foliageMap = useMemo(() => getVillageTexture("meadow", 2, 2), []);
  const canopy = useStoryMaterial(
    "#ffffff",
    0.9,
    "storybook-canopy",
    0.46,
    0.34,
    0.3,
    0.25,
    foliageMap,
    0
  );
  const grassMaterial = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.88,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    return applyStorybookWatercolor(material, {
      cacheKey: "storybook-grass",
      inkRimStrength: 0.26,
      pigmentPooling: 0.2,
      warmCoolShift: 0.06,
      grainStrength: 0.14,
    });
  }, []);
  useEffect(() => () => grassMaterial.dispose(), [grassMaterial]);
  const reedMaterial = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.86,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    return applyStorybookWatercolor(material, {
      cacheKey: "storybook-reed",
      inkRimStrength: 0.22,
      pigmentPooling: 0.18,
      warmCoolShift: 0.1,
      grainStrength: 0.14,
    });
  }, []);
  useEffect(() => () => reedMaterial.dispose(), [reedMaterial]);
  const lilyMaterial = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    return applyStorybookWatercolor(material, {
      cacheKey: "storybook-lily",
      inkRimStrength: 0.18,
      pigmentPooling: 0.16,
      warmCoolShift: 0.08,
      grainStrength: 0.12,
    });
  }, []);
  useEffect(() => () => lilyMaterial.dispose(), [lilyMaterial]);
  const blossom = useStoryMaterial(
    "#ffffff",
    0.58,
    "storybook-blossom",
    0.32,
    0.4,
    0.2,
    0.16,
    null,
    0
  );
  const scarf = useStoryMaterial(
    "#c45c45",
    0.84,
    "storybook-scarf",
    0.38,
    0.32,
    0.22,
    0.16,
    null,
    0
  );
  const boatWood = useStoryMaterial(
    "#b5814a",
    0.8,
    "storybook-boat",
    0.34,
    0.28,
    0.14,
    0.2,
    wood,
    0
  );
  const cartWood = useStoryMaterial(
    "#7c5838",
    0.88,
    "storybook-cart-wood",
    0.42,
    0.36,
    0.2,
    0.2,
    wood,
    0.02
  );
  const cartIron = useStoryMaterial(
    "#3c3a37",
    0.48,
    "storybook-cart-iron",
    0.5,
    0.18,
    0.06,
    0.12,
    null,
    0.42
  );
  const cartSack = useStoryMaterial(
    "#f4e6c8",
    0.9,
    "storybook-cart-sack",
    0.28,
    0.34,
    0.2,
    0.16
  );
  const cartPumpkin = useStoryMaterial(
    "#e8a23a",
    0.74,
    "storybook-cart-pumpkin",
    0.36,
    0.4,
    0.22,
    0.14
  );
  const cartCrate = useStoryMaterial(
    "#a56d3c",
    0.86,
    "storybook-cart-crate",
    0.4,
    0.32,
    0.18,
    0.2,
    wood,
    0.02
  );
  const cartMaterials = useMemo<CartMaterials>(
    () => ({
      wood: cartWood,
      iron: cartIron,
      sack: cartSack,
      pumpkin: cartPumpkin,
      crate: cartCrate,
      stem,
    }),
    [cartCrate, cartIron, cartPumpkin, cartSack, cartWood, stem]
  );
  const head = useStandardMaterial(HEAD, 0.7);
  const eyes = useStandardMaterial("#3b2c28", 0.6);
  const legs = useStandardMaterial("#8a5a3c", 0.8, {
    map: getSurfaceTexture("wood"),
  });
  const shadow = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#2a241c",
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    []
  );
  useEffect(() => () => shadow.dispose(), [shadow]);
  const lantern = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#e4b25c",
        roughness: 0.32,
        metalness: 0.58,
        emissive: "#ffb347",
        emissiveIntensity: timeOfDay === "dusk" ? 2.35 : 0.12,
      }),
    [timeOfDay]
  );
  const lanternGlow = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ffd7a1",
        transparent: true,
        opacity: timeOfDay === "dusk" ? 0.42 : 0,
        depthWrite: false,
        toneMapped: false,
      }),
    [timeOfDay]
  );
  useEffect(
    () => () => {
      lantern.dispose();
      lanternGlow.dispose();
    },
    [lantern, lanternGlow]
  );
  const coinCargo = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#f2c14e",
        roughness: 0.25,
        metalness: 0.55,
        emissive: "#a87818",
        emissiveIntensity: 0.45,
      }),
    []
  );
  const ammoCargo = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#ffd27a",
        emissive: "#ff9e2c",
        emissiveIntensity: 1.6,
        roughness: 0.35,
      }),
    []
  );
  const loadedAmmo = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#ffd27a",
        emissive: "#ff9e2c",
        emissiveIntensity: 1.8,
        roughness: 0.32,
      }),
    []
  );
  const emptyAmmo = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#4a3f35",
        transparent: true,
        opacity: 0.35,
        roughness: 0.9,
        depthWrite: false,
      }),
    []
  );
  const ammoOrb = useMemo(() => new THREE.SphereGeometry(0.042, 12, 10), []);
  useEffect(
    () => () => {
      coinCargo.dispose();
      ammoCargo.dispose();
      loadedAmmo.dispose();
      emptyAmmo.dispose();
      ammoOrb.dispose();
    },
    [ammoCargo, ammoOrb, coinCargo, emptyAmmo, loadedAmmo]
  );
  const creamRing = useStandardMaterial(CREAM, 0.55);
  const pipMaterials = useMemo(() => {
    const materials = {} as Record<VillageColorId, THREE.MeshStandardMaterial>;
    for (const color of VILLAGE_COLORS) {
      const hex = VILLAGE_COLOR_SPECS[color].roofHex;
      materials[color] = new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.42,
        metalness: 0.04,
        emissive: hex,
        emissiveIntensity: 0.2,
      });
    }
    return materials;
  }, []);
  useEffect(() => {
    const materials = Object.values(pipMaterials);
    return () => {
      for (const material of materials) material.dispose();
    };
  }, [pipMaterials]);

  const bridges = useMemo(() => {
    const decks = new Map<string, number>();
    for (const bridge of features.bridges) {
      decks.set(tileKey(bridge.gx, bridge.gz), bridge.deckY);
    }
    return decks;
  }, [features.bridges]);

  const destinations = useMemo(
    () =>
      Object.values(world.buildings)
        .filter(
          (building) => building.kind === "market" || building.kind === "mill"
        )
        .sort((a, b) => a.id.localeCompare(b.id)),
    [world.buildings]
  );

  const towers = useMemo(
    () =>
      Object.values(world.buildings)
        .filter((building) => building.kind === "tower")
        .sort((a, b) => a.id.localeCompare(b.id)),
    [world.buildings]
  );

  const unlinkedBuildings = useMemo(() => {
    if (world.mode !== "flow") return [];
    return Object.values(world.buildings)
      .filter(
        (building) =>
          (building.kind === "cottage" ||
            building.kind === "market" ||
            building.kind === "mill") &&
          !buildingTouchesPath(world, building.gx, building.gz)
      )
      .sort((a, b) => a.id.localeCompare(b.id));
  }, [world]);

  const birdBody = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#c4a574",
        roughness: 0.72,
        metalness: 0,
      }),
    []
  );
  const birdWing = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#f6f0e4",
        roughness: 0.64,
        metalness: 0,
        side: THREE.DoubleSide,
      }),
    []
  );
  useEffect(
    () => () => {
      birdBody.dispose();
      birdWing.dispose();
    },
    [birdBody, birdWing]
  );

  useFrame(() => {
    const agents = (simStateRef ?? heldSim).current.agents;
    for (const agent of agents) {
      const pose = villagerNodes.current.get(agent.id);
      if (!pose) continue;
      const [laneX, laneZ] = villagerLaneXZ(agent);
      pose.root.position.set(
        laneX,
        villagerDisplayY(agent, world, field, bridges),
        laneZ
      );
      pose.root.rotation.y = agent.heading;
      pose.body.position.y = Math.abs(Math.sin(agent.bobPhase)) * GENTLE_BOB;
      if (pose.lantern) {
        const swing = Math.sin(agent.bobPhase) * 0.2;
        pose.lantern.rotation.z = swing;
        pose.lantern.position.set(
          0.068 + swing * 0.02,
          0.108 + Math.cos(agent.bobPhase * 2) * 0.012,
          0.028
        );
      }
      const cart = pose.cart;
      if (cart) {
        let moved = 0;
        if (!Number.isFinite(cart.lastX)) {
          cart.lastX = laneX;
          cart.lastZ = laneZ;
        } else {
          moved = Math.hypot(laneX - cart.lastX, laneZ - cart.lastZ);
          cart.lastX = laneX;
          cart.lastZ = laneZ;
          if (moved > 0 && moved < 0.45) cart.spin -= moved / CART_WHEEL_RADIUS;
        }
        cart.left.rotation.x = cart.spin;
        cart.right.rotation.x = cart.spin;
        cart.root.position.y = Math.abs(Math.sin(agent.bobPhase * 2.15)) * 0.012;
        const jostle = Math.min(1, moved * 48);
        cart.cargo.position.y =
          CART_CARGO_Y +
          Math.sin(agent.bobPhase * 3.3) * (0.006 + 0.012 * jostle);
        cart.cargo.rotation.z =
          Math.sin(agent.bobPhase * 1.7) * (0.02 + 0.06 * jostle);
        cart.cargo.rotation.x =
          Math.cos(agent.bobPhase * 1.35) * (0.015 + 0.04 * jostle);
      }
    }
  });

  const showFlow = world.mode === "flow";

  return (
    <group name="village-life" raycast={ignoreRaycast}>
      {!painted&&<><StorybookGrove
        trees={nature.trees}
        flowers={nature.flowers}
        kit={kit}
        trunk={trunk}
        canopy={canopy}
        stem={stem}
        blossom={blossom}
        timeOfDay={timeOfDay}
      />
      <StorybookBoats boats={boats} kit={kit} wood={boatWood} />
      <StorybookBirds birds={birds} kit={kit} body={birdBody} wing={birdWing} />
      {simState.agents.map((agent) => (
        <Villager
          key={agent.id}
          agent={agent}
          kit={kit}
          legs={legs}
          head={head}
          eyes={eyes}
          shadow={shadow}
          scarf={scarf}
          lantern={lantern}
          lanternGlow={lanternGlow}
          showLantern={timeOfDay === "dusk"}
          coinCargo={coinCargo}
          ammoCargo={ammoCargo}
          cartMaterials={cartMaterials}
          groundY={villagerDisplayY(agent, world, field, bridges)}
          register={registerVillager}
        />
      ))}
      </>}
      <LivingMoments
        world={world}
        field={field}
        bridges={bridges}
        simRef={simStateRef ?? heldSim}
      />
      {showFlow
        ? towers.map((tower) => (
            <TowerAmmoRing
              key={tower.id}
              tower={tower}
              world={world}
              ammo={simState.combat.towerAmmo[tower.id] ?? 0}
              cap={getBuildingCombatLimits(tower).ammoCap}
              geometry={ammoOrb}
              loadedMaterial={loadedAmmo}
              emptyMaterial={emptyAmmo}
            />
          ))
        : null}
      {showFlow
        ? destinations.map((building) => {
            const demand = simState.demands[building.id];
            if (!demand || demand.pins <= 0) return null;
            return (
              <DemandPips
                key={building.id}
                building={building}
                world={world}
                pins={demand.pins}
                color={demand.color}
                kit={kit}
                pipMaterial={pipMaterials[demand.color]}
                ringMaterial={creamRing}
              />
            );
          })
        : null}
      {showFlow
        ? (simState.recentDeliveries ?? []).map((event) => {
            const texture = deliveryTextures.get(
              deliveryPopupStyle(event.harmony, event.plaza, event.cargo).key
            );
            if (!texture) return null;
            return (
              <DeliveryFloater
                key={event.id}
                gx={event.gx}
                gz={event.gz}
                at={event.at}
                texture={texture}
                world={world}
                simStateRef={simStateRef}
                fallbackSim={heldSim}
              />
            );
          })
        : null}
      {showFlow
        ? unlinkedBuildings.map((building) => {
            const [x, z] = gridToWorldXZ(
              building.gx,
              building.gz,
              world.width,
              world.height
            );
            const tile = getTileAt(world, building.gx, building.gz);
            const footprint =
              building.kind === "market"
                ? 1.16
                : building.kind === "mill"
                ? 0.88
                : 1;
            return (
              <group key={`unlinked:${building.id}`} position={[x, 0, z]}>
                <UnlinkedRing
                  gx={building.gx}
                  gz={building.gz}
                  y={elevationToWorldY(tile.elevation) + 0.05}
                  footprint={footprint}
                  geometry={kit.warnRing}
                />
              </group>
            );
          })
        : null}
      {/* Jams only slow Dusk ammo runners, so Day stays clear of the warning. */}
      {showFlow && timeOfDay === "dusk"
        ? simState.bottlenecks.map((bottleneck) => {
            const [x, z] = gridToWorldXZ(
              bottleneck.gx,
              bottleneck.gz,
              world.width,
              world.height
            );
            const tile = getTileAt(world, bottleneck.gx, bottleneck.gz);
            const deck = bridges.get(tileKey(bottleneck.gx, bottleneck.gz));
            // Path pads top out 0.056 above the tile; bridge crowns peak at deckY + 0.14.
            const y =
              deck !== undefined
                ? deck + 0.16
                : elevationToWorldY(tile.elevation) + 0.072;
            return (
              <group
                key={`${bottleneck.gx},${bottleneck.gz}`}
                position={[x, 0, z]}
              >
                <BottleneckHalo
                  gx={bottleneck.gx}
                  gz={bottleneck.gz}
                  y={y}
                  geometry={kit.halo}
                />
                {!painted && jamTexture ? (
                  <JamMarker
                    y={y}
                    phase={bottleneck.gx * 0.7 + bottleneck.gz * 0.45}
                    texture={jamTexture}
                  />
                ) : null}
              </group>
            );
          })
        : null}
    </group>
  );
}
