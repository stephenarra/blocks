/**
 * Cliffside Harbor terrain feature layer for the clean village engine.
 *
 * Plain Three.js, zero React. Draws derived cliffs and waterfalls from the
 * edited place, plus starter stairs/surf on the Cliffside Harbor baseline:
 * - dramatic layered rock cliff faces along `cliff` shelves and authored crags,
 * - animated instanced surf rings along the cove, gorge and surf zones,
 * - a shader-driven waterfall ribbon with rising mist puffs,
 * - batched stone stairs occupying completed cliff-foot squares,
 * - batched navigable rope suspension bridges over authored water cells.
 *
 * Classic-island `hill` cells are gentle walkable rises, so they draw no rock
 * cliff strata or traversal aids.
 *
 * All static geometry is merged through `mergeStaticGroup`; dynamic surf,
 * waterfall and mist use pooled resources. Everything is disposed together in
 * the idempotent `dispose()` and `update()` never allocates per frame.
 */

import * as THREE from "three";

import { mergeStaticGroup } from "./batch";
import { resolveStairFlight, STAIR_FLIGHT_RUN } from "./cliffStairs";
import {
  deriveBackdropCapabilities,
  resolvePlaceBackdrop,
  villageBackdropSignature,
} from "./villageEnvironment";
import type { CliffsideCliffFace } from "./cliffsidePreset";
import { TILE_SIZE, gridToWorld, sampleTerrainHeight } from "./buildings";
import {
  resolvePlaceCliffLayout,
  type PlaceWaterfall,
} from "./placeLayout";
import { createVillageMaterialKit, type VillageMaterialKit } from "./kit";
import { createWashMaterial, washUniforms } from "./paint";
import type { VillagePlan } from "./resolve";
import { markVillageShadowProxy } from "./shadowProxy";
import {
  createSketchBox,
  createSketchCylinder,
  createSketchPlank,
  type SketchBoxOptions,
} from "./sketchGeometry";
import type { VillageWorldState } from "./world";

export const CLIFFSIDE_FEATURES_LAYER_NAME = "village-cliffside-features";
export const CLIFFSIDE_SURF_POOL = 240;
export const CLIFFSIDE_WATERFALL_SHADER_NAME = "cliffside-waterfall";

const TAU = Math.PI * 2;
const WATER_SURFACE_Y = -0.042;
const HILL_EDGE_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export interface CliffsideFeatureCounts {
  cliffs: number;
  surf: number;
  waterfalls: number;
  stairs: number;
  ropeBridges: number;
}

export interface CliffsideFeaturesLayer {
  group: THREE.Group;
  sync(world: VillageWorldState, plan: VillagePlan): void;
  rebuild(world: VillageWorldState, plan: VillagePlan): void;
  update(dt: number, elapsed: number, duskFactor?: number): void;
  getCounts(): CliffsideFeatureCounts;
  dispose(): void;
}

interface SurfSite {
  x: number;
  y: number;
  z: number;
  radius: number;
  stretchX: number;
  stretchZ: number;
  rotation: number;
  phase: number;
  speed: number;
  strength: number;
  driftX: number;
  driftZ: number;
}

interface WaterfallPuff {
  mesh: THREE.Mesh;
  originX: number;
  originY: number;
  originZ: number;
  radius: number;
  rise: number;
  phase: number;
  speed: number;
  angle: number;
}

interface WaterfallRibbonEntry {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
}

function hashCell(x: number, z: number, salt: number): number {
  let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(z + 1274126177, 2246822519);
  h = Math.imul(h ^ salt, 3266489917);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function cellCenter(
  x: number,
  z: number,
  size: number
): { x: number; z: number } {
  const [wx, , wz] = gridToWorld(x, z, size, 0);
  return { x: wx, z: wz };
}

function neighborKind(
  state: VillageWorldState,
  x: number,
  z: number
): "water" | "bank" | "meadow" | "hill" | "cliff" | null {
  if (x < 0 || z < 0 || x >= state.size || z >= state.size) return null;
  return state.terrain[z]?.[x]?.kind ?? null;
}

interface ShadowProxyCaster {
  root: THREE.Group;
  material: THREE.Material;
  geometry: THREE.BufferGeometry;
}

/**
 * Coarse shadow-only version of a sketch box: same placement, batter, belly
 * and seed, but far fewer interior vertices. The visible mesh keeps its full
 * hand-drawn subdivisions; only the shadow pass uses this proxy.
 */
function createShadowProxyBox(
  w: number,
  h: number,
  d: number,
  opts?: SketchBoxOptions
): THREE.BufferGeometry {
  return createSketchBox(w, h, d, {
    ...opts,
    widthSegments: Math.min(2, opts?.widthSegments ?? 2),
    heightSegments: 1,
    depthSegments: Math.min(2, opts?.depthSegments ?? 2),
  });
}

function addStaticMesh(
  root: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rotationY = 0,
  rotationX = 0,
  rotationZ = 0,
  castShadow = true,
  shadowProxy?: ShadowProxyCaster
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rotationX, rotationY, rotationZ);
  mesh.castShadow = shadowProxy ? false : castShadow;
  mesh.receiveShadow = true;
  root.add(mesh);
  if (shadowProxy) {
    const proxy = new THREE.Mesh(shadowProxy.geometry, shadowProxy.material);
    proxy.position.copy(mesh.position);
    proxy.rotation.copy(mesh.rotation);
    proxy.castShadow = true;
    proxy.receiveShadow = false;
    shadowProxy.root.add(proxy);
  }
  return mesh;
}

function addCylinderBetween(
  root: THREE.Group,
  material: THREE.Material,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radius: number,
  seed: number,
  castShadow = true
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const length = Math.hypot(dx, dy, dz);
  if (length <= 1e-5) return;
  const geometry = createSketchCylinder(radius, radius, length, 5, 2, {
    amplitude: 0.018,
    frequency: 3.4,
    seed,
    lockBottom: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
  mesh.quaternion.setFromUnitVectors(
    UNIT_Y,
    SCRATCH_DIR.set(dx, dy, dz).normalize()
  );
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  root.add(mesh);
}

const UNIT_Y = new THREE.Vector3(0, 1, 0);
const SCRATCH_DIR = new THREE.Vector3();

function disposeGroupGeometries(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
  });
  root.clear();
}

function createWaterfallRibbonGeometry(
  width: number,
  height: number
): THREE.BufferGeometry {
  const cols = 6;
  const rows = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    const v = row / rows;
    for (let col = 0; col <= cols; col += 1) {
      const u = col / cols;
      const across = u - 0.5;
      const taper = 1 + v * 0.18;
      const x = across * width * taper;
      const y = -v * height;
      const z =
        Math.sin(v * Math.PI * 0.9) * 0.16 +
        Math.sin(u * Math.PI * 3 + v * 4.2) * 0.025;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const a = row * (cols + 1) + col;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Classic-island cascades follow the sculpted hill slope itself: a shallow
 * ribbon draped just above the terrain from the elevated source cell down to
 * the brook surface. It reads as a small cascade rather than a tall vertical
 * waterfall curtain floating above the low walkable hills.
 */
function createCascadeRibbonGeometry(
  world: VillageWorldState,
  fall: PlaceWaterfall,
  size: number
): THREE.BufferGeometry {
  const cols = 4;
  const rows = 10;
  const [sourceX, , sourceZ] = gridToWorld(
    fall.source.x,
    fall.source.z,
    size,
    0
  );
  const [waterX, , waterZ] = gridToWorld(fall.x, fall.z, size, 0);
  const dirX = waterX - sourceX;
  const dirZ = waterZ - sourceZ;
  const length = Math.hypot(dirX, dirZ) || 1;
  const unitX = dirX / length;
  const unitZ = dirZ / length;
  const perpX = -unitZ;
  const perpZ = unitX;
  const gridDx = fall.x - fall.source.x;
  const gridDz = fall.z - fall.source.z;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    const v = row / rows;
    const t = v * 1.06;
    const centerX = sourceX + dirX * t;
    const centerZ = sourceZ + dirZ * t;
    const surfaceY = sampleTerrainHeight(
      world,
      fall.source.x + gridDx * t,
      fall.source.z + gridDz * t
    );
    const y = Math.max(surfaceY + 0.045, WATER_SURFACE_Y + 0.025);
    const width = 0.5 + v * 0.14;
    for (let col = 0; col <= cols; col += 1) {
      const u = col / cols;
      const across = (u - 0.5) * width;
      positions.push(
        centerX + perpX * across,
        y,
        centerZ + perpZ * across
      );
      uvs.push(u, v);
    }
  }
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const a = row * (cols + 1) + col;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

const WATERFALL_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WATERFALL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uWaterColor;
  uniform vec3 uFoamColor;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.7, 3.1)), u.x),
      mix(hash21(i + vec2(0.0, 7.3)), hash21(i + vec2(4.1, 9.7)), u.y),
      u.y
    );
  }

  void main() {
    float streakA = vnoise(vec2(vUv.x * 7.0, vUv.y * 3.2 - uTime * 0.9));
    float streakB = vnoise(vec2(vUv.x * 15.0 + 2.4, vUv.y * 6.0 - uTime * 1.45));
    float foam = smoothstep(0.42, 0.8, streakA * 0.6 + streakB * 0.4 + vUv.y * 0.28);
    float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
    vec3 color = mix(uWaterColor, uFoamColor, foam);
    float alpha = (0.55 + foam * 0.38) * edge * uOpacity;
    gl_FragColor = vec4(color, alpha);
  }
`;

export function createCliffsideFeaturesLayer(): CliffsideFeaturesLayer {
  const group = new THREE.Group();
  group.name = CLIFFSIDE_FEATURES_LAYER_NAME;

  const staticRoot = new THREE.Group();
  staticRoot.name = "cliffside-static";
  const shadowProxyRoot = new THREE.Group();
  shadowProxyRoot.name = "cliffside-shadow-proxies";
  const waterfallRoot = new THREE.Group();
  waterfallRoot.name = "cliffside-waterfalls";
  const mistRoot = new THREE.Group();
  mistRoot.name = "cliffside-waterfall-mist";
  group.add(staticRoot, shadowProxyRoot, waterfallRoot, mistRoot);

  const counts: CliffsideFeatureCounts = {
    cliffs: 0,
    surf: 0,
    waterfalls: 0,
    stairs: 0,
    ropeBridges: 0,
  };

  let kit: VillageMaterialKit | null = null;
  let resourcesReady = false;
  let disposed = false;
  let syncSignature: string | null = null;

  // Dynamic resources are lazily created the first time a cliffside world is
  // synced, so classic-island games pay no extra texture/material cost.
  let surfMesh: THREE.InstancedMesh | null = null;
  let surfMaterial: THREE.MeshBasicMaterial | null = null;
  let surfGeometry: THREE.RingGeometry | null = null;
  let waterfallMaterial: THREE.ShaderMaterial | null = null;
  let mistGeometry: THREE.SphereGeometry | null = null;
  let mistMaterial: THREE.MeshBasicMaterial | null = null;
  // Authored cliff rock pigments carry the lighter rock contour mask so the
  // selective-ink pass can distinguish crags from pencilled architecture.
  let rockSunMaterial: THREE.MeshStandardMaterial | null = null;
  let rockShadeMaterial: THREE.MeshStandardMaterial | null = null;

  const surfSites: SurfSite[] = [];
  const waterfallRibbons: WaterfallRibbonEntry[] = [];
  const waterfallPuffs: WaterfallPuff[] = [];
  const surfDummy = new THREE.Object3D();

  const ensureResources = (): void => {
    if (resourcesReady) return;
    resourcesReady = true;
    kit = createVillageMaterialKit();

    rockSunMaterial = createWashMaterial("#c8b08c", washUniforms, {
      roughness: 0.95,
      metalness: 0.01,
      surfaceStyle: "cliff",
      hatchStrength: 0.05,
      wetEdgeStrength: 0.5,
      shadeColor: "#a28a6c",
      pencilMask: 0.3,
    });
    rockShadeMaterial = createWashMaterial("#a78e72", washUniforms, {
      roughness: 0.96,
      metalness: 0.01,
      surfaceStyle: "cliff",
      hatchStrength: 0.06,
      wetEdgeStrength: 0.52,
      shadeColor: "#866f59",
      pencilMask: 0.3,
    });

    // Small broken crescent arcs (not full rings) that hug shore contact.
    surfGeometry = new THREE.RingGeometry(0.68, 0.9, 10, 1, -Math.PI * 0.34, Math.PI * 0.68);
    surfGeometry.rotateX(-Math.PI / 2);
    surfMaterial = new THREE.MeshBasicMaterial({
      color: "#f6f0e1",
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    surfMesh = new THREE.InstancedMesh(
      surfGeometry,
      surfMaterial,
      CLIFFSIDE_SURF_POOL
    );
    surfMesh.name = "cliffside-surf";
    surfMesh.count = 0;
    surfMesh.visible = false;
    surfMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    surfMesh.renderOrder = 3;
    surfMesh.userData.dynamic = true;
    surfMesh.frustumCulled = false;
    group.add(surfMesh);

    waterfallMaterial = new THREE.ShaderMaterial({
      name: CLIFFSIDE_WATERFALL_SHADER_NAME,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.92 },
        uWaterColor: { value: new THREE.Color("#7eb6c2") },
        uFoamColor: { value: new THREE.Color("#f7f2e4") },
      },
      vertexShader: WATERFALL_VERTEX,
      fragmentShader: WATERFALL_FRAGMENT,
    });

    mistGeometry = new THREE.SphereGeometry(1, 8, 6);
    mistMaterial = new THREE.MeshBasicMaterial({
      color: "#f4edde",
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
  };

  const clearStatic = (): void => {
    for (const root of [staticRoot, shadowProxyRoot]) {
      for (const child of [...root.children]) {
        disposeGroupGeometries(child);
        root.remove(child);
      }
      disposeGroupGeometries(root);
    }
  };

  const clearWaterfall = (): void => {
    for (const entry of waterfallRibbons) {
      waterfallRoot.remove(entry.mesh);
      entry.geometry.dispose();
    }
    waterfallRibbons.length = 0;
    for (const puff of waterfallPuffs) {
      mistRoot.remove(puff.mesh);
    }
    waterfallPuffs.length = 0;
    waterfallRoot.clear();
    mistRoot.clear();
  };

  const buildCliffs = (
    state: VillageWorldState,
    terrainKit: VillageMaterialKit,
    authoredCliffFaces: readonly CliffsideCliffFace[]
  ): void => {
    const size = state.size;
    const rockSun = rockSunMaterial ?? terrainKit.stone;
    const rockShade = rockShadeMaterial ?? terrainKit.apron;

    // Each cliff site is three overlapping weathered strata (broad battered
    // foot, stepped mid face, broken cap brow) plus occasional protruding
    // ledges and sea-stack boulders so silhouettes never read as straight
    // rectangular columns.
    const addCliffStrata = (
      centerX: number,
      centerZ: number,
      rotation: number,
      alongX: number,
      alongZ: number,
      bottom: number,
      top: number,
      width: number,
      height: number,
      depth: number,
      seed: number,
      r1: number,
      r2: number,
      r3: number
    ): void => {
      const perpX = -alongZ;
      const perpZ = alongX;
      const push = (distance: number, side = 0): { x: number; z: number } => ({
        x: centerX + alongX * distance + perpX * side,
        z: centerZ + alongZ * distance + perpZ * side,
      });

      // 1. Broad battered foot buttress.
      const baseH = height * 0.64;
      const basePos = push(0.36 + r2 * 0.1);
      const baseW = width * (1.02 + r1 * 0.14);
      const baseD = depth * (1.04 + r2 * 0.16);
      const baseOpts: SketchBoxOptions = {
        amplitude: 0.062,
        frequency: 2.9,
        seed: seed + 11,
        lockBottom: true,
        widthSegments: 3,
        heightSegments: 2,
        depthSegments: 2,
        batter: 0.32 + r1 * 0.12,
        belly: 0.1,
      };
      const baseGeo = createSketchBox(baseW, baseH, baseD, baseOpts);
      addStaticMesh(
        staticRoot,
        baseGeo,
        rockShade,
        basePos.x,
        bottom + baseH * 0.5,
        basePos.z,
        rotation + (r2 - 0.5) * 0.14,
        0,
        (r1 - 0.5) * 0.07,
        true,
        {
          root: shadowProxyRoot,
          material: rockShade,
          geometry: createShadowProxyBox(baseW, baseH, baseD, baseOpts),
        }
      );

      // 2. Stepped mid face with a slight shift and lean over the foot.
      const midH = height * (0.52 + r3 * 0.06);
      const midTop = top + (r2 - 0.5) * 0.22;
      const midPos = push(0.42 + r3 * 0.08, (r1 - 0.5) * 0.16);
      const midW = width * (0.84 + r2 * 0.16);
      const midD = depth * (0.8 + r1 * 0.16);
      const midOpts: SketchBoxOptions = {
        amplitude: 0.07,
        frequency: 3.1,
        seed: seed + 37,
        lockBottom: true,
        widthSegments: 3,
        heightSegments: 3,
        depthSegments: 2,
        batter: 0.24 + r2 * 0.12,
        belly: 0.07,
      };
      const midGeo = createSketchBox(midW, midH, midD, midOpts);
      addStaticMesh(
        staticRoot,
        midGeo,
        (seed & 1) === 0 ? rockSun : rockShade,
        midPos.x,
        midTop - midH * 0.5,
        midPos.z,
        rotation + (r1 - 0.5) * 0.22,
        0,
        (r3 - 0.5) * 0.08,
        true,
        {
          root: shadowProxyRoot,
          material: rockShade,
          geometry: createShadowProxyBox(midW, midH, midD, midOpts),
        }
      );

      // 3. Broken cap brow crowning the crag.
      const capH = 0.18 + r3 * 0.17;
      const capTop = top + 0.06 + r1 * 0.08;
      const capPos = push(0.36 + r1 * 0.06, (r2 - 0.5) * 0.18);
      const capW = width * (0.78 + r2 * 0.18);
      const capD = depth * (0.72 + r3 * 0.16);
      const capOpts: SketchBoxOptions = {
        amplitude: 0.055,
        frequency: 3.6,
        seed: seed + 71,
        lockBottom: false,
        widthSegments: 3,
        heightSegments: 1,
        depthSegments: 2,
        batter: 0.14,
        belly: 0.05,
      };
      const capGeo = createSketchBox(capW, capH, capD, capOpts);
      addStaticMesh(
        staticRoot,
        capGeo,
        rockSun,
        capPos.x,
        capTop - capH * 0.5,
        capPos.z,
        rotation + (r3 - 0.5) * 0.24,
        0,
        (r1 - 0.5) * 0.1,
        true,
        {
          root: shadowProxyRoot,
          material: rockShade,
          geometry: createShadowProxyBox(capW, capH, capD, capOpts),
        }
      );

      // 4. Occasional jutting ledge/shoulder breaks up the outline.
      if (r3 > 0.42) {
        const ledgeW = width * (0.3 + r1 * 0.18);
        const ledgeH = 0.16 + r2 * 0.2;
        const ledgePos = push(0.52 + r2 * 0.12, (r1 > 0.5 ? 1 : -1) * width * 0.24);
        const ledgeOpts: SketchBoxOptions = {
          amplitude: 0.06,
          frequency: 4.1,
          seed: seed + 113,
          lockBottom: false,
          widthSegments: 2,
          heightSegments: 2,
          depthSegments: 2,
          batter: 0.22,
          belly: 0.09,
        };
        const ledgeGeo = createSketchBox(
          ledgeW,
          ledgeH,
          depth * 0.58,
          ledgeOpts
        );
        addStaticMesh(
          staticRoot,
          ledgeGeo,
          rockSun,
          ledgePos.x,
          bottom + height * (0.34 + r2 * 0.36),
          ledgePos.z,
          rotation + (r1 - 0.5) * 0.5,
          0,
          (r2 - 0.5) * 0.26,
          true,
          {
            root: shadowProxyRoot,
            material: rockShade,
            geometry: createShadowProxyBox(
              ledgeW,
              ledgeH,
              depth * 0.58,
              ledgeOpts
            ),
          }
        );
      }
    };

    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const cell = state.terrain[z]?.[x];
        if (!cell || cell.kind !== "cliff") continue;
        const topBase = sampleTerrainHeight(state, x, z);
        for (const [dx, dz] of HILL_EDGE_DIRECTIONS) {
          const nx = x + dx;
          const nz = z + dz;
          const kind = neighborKind(state, nx, nz);
          if (kind === "cliff") continue;
          const center = cellCenter(x, z, size);
          const rotation = Math.atan2(dx, dz);
          const r1 = hashCell(x * 2 + dx, z * 2 + dz, 0x51);
          const r2 = hashCell(x * 3 - dz, z * 3 + dx, 0x77);
          const r3 = hashCell(x * 4 + dz, z * 4 - dx, 0x9b);
          const toWater = kind === "water" || kind === null;
          const neighborY =
            kind && kind !== "water"
              ? sampleTerrainHeight(state, nx, nz)
              : WATER_SURFACE_Y - 0.24;
          const bottom = Math.min(neighborY - 0.12, WATER_SURFACE_Y - 0.18);
          const top = topBase + 0.08 - r1 * 0.1;
          const height = Math.max(0.54, top - bottom);
          const width = 0.68 + r1 * 0.24;
          const depth = 0.48 + r2 * 0.16;
          addCliffStrata(
            center.x,
            center.z,
            rotation,
            dx,
            dz,
            bottom,
            top,
            width,
            height,
            depth,
            Math.floor(r1 * 10000) + x * 31 + z * 17,
            r1,
            r2,
            r3
          );
          counts.cliffs += 3;

          if (toWater && r1 > 0.28) {
            // Wave-worn sea-stack boulders at the cliff foot.
            const boulderCount = r2 > 0.56 ? 2 : 1;
            for (let b = 0; b < boulderCount; b += 1) {
              const br = hashCell(x * 7 + b, z * 5 - b, 0x3d);
              const boulderH = 0.2 + br * 0.24 - b * 0.06;
              const boulderBottom = WATER_SURFACE_Y - 0.16;
              const boulderTop = WATER_SURFACE_Y + boulderH;
              const boulderW = width * (0.42 + br * 0.28);
              const boulderD = depth * (0.5 + r1 * 0.3);
              const boulderHeight = Math.max(0.16, boulderTop - boulderBottom);
              const boulderOpts: SketchBoxOptions = {
                amplitude: 0.07,
                frequency: 4.3,
                seed: Math.floor(br * 10000) + x * 13 + z * 7 + b * 29,
                lockBottom: true,
                widthSegments: 2,
                heightSegments: 2,
                depthSegments: 2,
                batter: 0.42,
                belly: 0.18,
              };
              const geometry = createSketchBox(
                boulderW,
                boulderHeight,
                boulderD,
                boulderOpts
              );
              const side = (b === 0 ? 1 : -1) * (0.18 + br * 0.24);
              addStaticMesh(
                staticRoot,
                geometry,
                b === 0 ? rockShade : rockSun,
                center.x + dx * (0.48 + r1 * 0.24) + -dz * side,
                (boulderBottom + boulderTop) * 0.5,
                center.z + dz * (0.48 + r1 * 0.24) + dx * side,
                rotation + br * 1.1,
                0,
                (br - 0.5) * 0.16,
                true,
                {
                  root: shadowProxyRoot,
                  material: rockShade,
                  geometry: createShadowProxyBox(
                    boulderW,
                    boulderHeight,
                    boulderD,
                    boulderOpts
                  ),
                }
              );
            }
            counts.cliffs += boulderCount;
          }
        }
      }
    }

    // Authored hero cliff faces add extra-tall layered crags where the
    // terrain is still a cliff shelf (so painted-away cliffs disappear).
    for (const face of authoredCliffFaces) {
      const cell = state.terrain[face.z]?.[face.x];
      if (!cell || cell.kind !== "cliff") continue;
      const center = cellCenter(face.x, face.z, size);
      const dx =
        face.direction === "east"
          ? 1
          : face.direction === "west"
            ? -1
            : 0;
      const dz =
        face.direction === "south"
          ? 1
          : face.direction === "north"
            ? -1
            : 0;
      const perpX = -dz;
      const perpZ = dx;
      const rotation = Math.atan2(dx, dz);
      const chunkCount = Math.max(2, Math.round(face.width / 0.7));
      const topBase = sampleTerrainHeight(state, face.x, face.z) + 0.16;
      const neighbor = neighborKind(state, face.x + dx, face.z + dz);
      const bottom =
        neighbor === "water" || neighbor === null
          ? WATER_SURFACE_Y - 0.32
          : sampleTerrainHeight(state, face.x + dx, face.z + dz) - 0.16;
      for (let i = 0; i < chunkCount; i += 1) {
        const along =
          -face.width * 0.5 + ((i + 0.5) / chunkCount) * face.width;
        const r1 = hashCell(face.x * 5 + i, face.z * 5 - i, 0xc1);
        const r2 = hashCell(face.x * 7 - i, face.z * 3 + i, 0xd3);
        const r3 = hashCell(face.x * 11 + i, face.z * 13 - i, 0xe7);
        const top = topBase + (r1 - 0.5) * 0.3;
        const height = Math.max(1.15, top - bottom);
        const chunkW = (face.width / chunkCount) * (1.08 + r2 * 0.22);
        const depth = 0.62 + r1 * 0.2;
        addCliffStrata(
          center.x + perpX * along,
          center.z + perpZ * along,
          rotation,
          dx,
          dz,
          bottom,
          top,
          chunkW,
          height,
          depth,
          8500 + face.x * 29 + face.z * 17 + i * 53,
          r1,
          r2,
          r3
        );
        counts.cliffs += 3;
      }
      // Talus boulders along the foot of the hero face.
      for (let b = 0; b < 2; b += 1) {
        const br = hashCell(face.x * 3 + b, face.z * 9 - b, 0xf1);
        const along = (b === 0 ? -1 : 1) * face.width * (0.28 + br * 0.14);
        const footY = Math.min(
          neighbor === "water" || neighbor === null
            ? WATER_SURFACE_Y
            : sampleTerrainHeight(state, face.x + dx, face.z + dz),
          WATER_SURFACE_Y
        );
        const boulderH = 0.26 + br * 0.24;
        const talusW = 0.32 + br * 0.24;
        const talusH = boulderH + 0.16;
        const talusD = 0.34 + br * 0.12;
        const talusOpts: SketchBoxOptions = {
          amplitude: 0.075,
          frequency: 4.4,
          seed: 8600 + face.x * 19 + face.z * 23 + b * 37,
          lockBottom: true,
          widthSegments: 2,
          heightSegments: 2,
          depthSegments: 2,
          batter: 0.42,
          belly: 0.18,
        };
        const geo = createSketchBox(talusW, talusH, talusD, talusOpts);
        addStaticMesh(
          staticRoot,
          geo,
          b === 0 ? rockShade : rockSun,
          center.x + dx * (0.6 + br * 0.16) + perpX * along,
          footY - 0.08 + talusH * 0.5,
          center.z + dz * (0.6 + br * 0.16) + perpZ * along,
          rotation + br * 1.3,
          0,
          (br - 0.5) * 0.18,
          true,
          {
            root: shadowProxyRoot,
            material: rockShade,
            geometry: createShadowProxyBox(
              talusW,
              talusH,
              talusD,
              talusOpts
            ),
          }
        );
        counts.cliffs += 1;
      }
    }
  };

  const buildStairs = (
    state: VillageWorldState,
    terrainKit: VillageMaterialKit
  ): void => {
    const size = state.size;
    const stairs = state.stairs;
    if (!stairs || stairs.size === 0) return;
    const ordered = [...stairs.entries()].sort(([a], [b]) =>
      a.localeCompare(b)
    );
    for (const [key, stair] of ordered) {
      if (!stair.complete) continue;
      const [xPart, zPart] = key.split(",");
      const fromX = Number(xPart);
      const fromZ = Number(zPart);
      if (!Number.isInteger(fromX) || !Number.isInteger(fromZ)) continue;
      const flight = resolveStairFlight(
        state,
        { x: fromX, z: fromZ, facing: stair.facing },
        (gx, gz) => sampleTerrainHeight(state, gx, gz)
      );
      if (!flight || flight.rise < 0.32) continue;
      const from = cellCenter(fromX, fromZ, size);
      const { dx, dz, lowY, highY, steps, stepDepth } = flight;
      const rotation = Math.atan2(dx, dz);
      const width = 0.84;
      const landingCenter = -0.26;
      const landingOpts: SketchBoxOptions = {
        amplitude: 0.016,
        frequency: 4.2,
        seed: 9050 + fromX * 13 + fromZ * 7,
        lockBottom: true,
        widthSegments: 2,
        heightSegments: 1,
        depthSegments: 2,
        batter: 0.02,
        belly: 0.01,
      };
      addStaticMesh(
        staticRoot,
        createSketchBox(width, 0.08, 0.48, landingOpts),
        terrainKit.apron,
        from.x + dx * landingCenter,
        lowY + 0.005,
        from.z + dz * landingCenter,
        rotation
      );

      // Full-height flight occupying the cliff-facing half of the square.
      // Treads stack from the landing up to the shelf top so the whole cliff
      // rise reads as stairs instead of a buried 1x1 slab.
      for (let i = 0; i < steps; i += 1) {
        const stepProgress = (i + 1) / steps;
        const s = ((i + 0.5) / steps) * STAIR_FLIGHT_RUN;
        const bottom = lowY - 0.05;
        const top = lowY + flight.rise * stepProgress + 0.03;
        const height = Math.max(0.16, top - bottom);
        const geometry = createSketchBox(width, height, stepDepth * 1.08, {
          amplitude: 0.014,
          frequency: 3.8,
          seed: 9100 + i * 37 + fromX * 11 + fromZ * 7,
          lockBottom: true,
          widthSegments: 2,
          heightSegments: 2,
          depthSegments: 1,
          batter: 0.03,
          belly: 0.015,
        });
        addStaticMesh(
          staticRoot,
          geometry,
          i % 2 === 0 ? terrainKit.stone : terrainKit.apron,
          from.x + dx * s,
          bottom + height * 0.5,
          from.z + dz * s,
          rotation
        );
      }

      // Timber handrails frame the flight silhouette at full cliff height.
      const halfWidth = width * 0.5 - 0.035;
      for (const side of [-1, 1]) {
        const lateralX = -dz * side * halfWidth;
        const lateralZ = dx * side * halfWidth;
        const railBaseY = lowY + 0.26;
        const railTopY = highY + 0.24;
        const segs = 3;
        for (let j = 0; j <= segs; j += 1) {
          const t = j / segs;
          const s = STAIR_FLIGHT_RUN * (0.04 + t * 0.92);
          const surfaceY =
            lowY + flight.rise * Math.min(1, s / STAIR_FLIGHT_RUN);
          const topY = railBaseY + (railTopY - railBaseY) * t;
          addCylinderBetween(
            staticRoot,
            terrainKit.darkTimber,
            from.x + dx * s + lateralX,
            surfaceY + 0.02,
            from.z + dz * s + lateralZ,
            from.x + dx * s + lateralX,
            topY,
            from.z + dz * s + lateralZ,
            0.016,
            9200 + fromX * 17 + fromZ * 11 + j * 13 + side,
            false
          );
        }
        addCylinderBetween(
          staticRoot,
          terrainKit.darkTimber,
          from.x + dx * STAIR_FLIGHT_RUN * 0.04 + lateralX,
          railBaseY,
          from.z + dz * STAIR_FLIGHT_RUN * 0.04 + lateralZ,
          from.x + dx * STAIR_FLIGHT_RUN * 0.96 + lateralX,
          railTopY,
          from.z + dz * STAIR_FLIGHT_RUN * 0.96 + lateralZ,
          0.014,
          9300 + fromX * 19 + fromZ * 7 + side,
          false
        );
      }
      counts.stairs += 1;
    }
  };

  const buildRopeBridge = (
    state: VillageWorldState,
    buildingX: number,
    buildingZ: number,
    terrainKit: VillageMaterialKit,
    endpointCells: readonly [{ x: number; z: number }, { x: number; z: number }],
    span: number,
    status: "open" | "damaged" = "open"
  ): void => {
    const damaged = status === "damaged";
    const size = state.size;
    const center = cellCenter(buildingX, buildingZ, size);
    const from = cellCenter(endpointCells[0].x, endpointCells[0].z, size);
    const to = cellCenter(endpointCells[1].x, endpointCells[1].z, size);
    const len = Math.hypot(to.x - from.x, to.z - from.z) || 1;
    const dirX = (to.x - from.x) / len;
    const dirZ = (to.z - from.z) / len;
    const fromGround = sampleTerrainHeight(
      state,
      endpointCells[0].x,
      endpointCells[0].z
    );
    const toGround = sampleTerrainHeight(
      state,
      endpointCells[1].x,
      endpointCells[1].z
    );
    const perpX = -dirZ;
    const perpZ = dirX;
    const yaw = Math.atan2(dirX, dirZ);
    const stoneShade = rockShadeMaterial ?? terrainKit.stone;
    const stoneSun = rockSunMaterial ?? terrainKit.apron;

    const startX = center.x - dirX * span * 0.5;
    const startZ = center.z - dirZ * span * 0.5;
    const endX = center.x + dirX * span * 0.5;
    const endZ = center.z + dirZ * span * 0.5;
    const plankThickness = 0.045;
    const deckEndTop = 0.3 + plankThickness * 0.5;
    const deckTopAt = (sag: number): number =>
      0.3 - 0.15 * sag + plankThickness * 0.5;

    // Timber deck planks with a gentle catenary sag. A damaged span loses its
    // centre boards and the boards beside the gap tip down toward the water so
    // a closed crossing reads as broken before reading the HUD.
    const boardCount = 11;
    for (let i = 0; i < boardCount; i += 1) {
      if (damaged && (i === 4 || i === 5 || i === 6)) continue;
      const t = i / (boardCount - 1);
      const sagCurve = 1 - Math.pow(2 * t - 1, 2);
      const collapse = damaged ? sagCurve * 0.34 : 0;
      const deckY = 0.3 - 0.15 * sagCurve - collapse;
      const x = startX + (endX - startX) * t;
      const z = startZ + (endZ - startZ) * t;
      const r = hashCell(i, buildingX + buildingZ, 0xb4);
      const geometry = createSketchPlank(
        0.68 + r * 0.03,
        plankThickness,
        0.112,
        7200 + i * 19 + buildingX * 7
      );
      const gapTilt =
        damaged && i === 3
          ? 0.5
          : damaged && i === 7
            ? -0.5
            : 0;
      addStaticMesh(
        staticRoot,
        geometry,
        i % 2 === 0 ? terrainKit.oak : terrainKit.darkTimber,
        x,
        deckY + (r - 0.5) * 0.01,
        z,
        yaw + (r - 0.5) * 0.06,
        (r - 0.5) * 0.05 + gapTilt,
        (r - 0.5) * 0.04
      );
    }

    // Stone abutments and short approach step landings at both banks so the
    // deck meets the terrain instead of stopping abruptly at the crossing.
    const bridgeEnds: ReadonlyArray<readonly [number, number, number, number]> = [
      [startX, startZ, 1, fromGround],
      [endX, endZ, -1, toGround],
    ];
    for (const [postEndX, postEndZ, inwardSign, groundY] of bridgeEnds) {
      const sideSign = inwardSign === 1 ? -1 : 1;
      const r = hashCell(
        Math.round(postEndX * 13),
        Math.round(postEndZ * 17),
        0x91
      );
      const abutmentTop = deckEndTop - 0.012;
      const abutmentBottom = groundY - 0.16;
      const abutmentHeight = Math.max(0.2, abutmentTop - abutmentBottom);
      const abutment = createSketchBox(0.94, abutmentHeight, 0.3, {
        amplitude: 0.035,
        frequency: 3.4,
        seed: 7310 + Math.round(r * 100),
        lockBottom: true,
        widthSegments: 3,
        heightSegments: 2,
        depthSegments: 2,
        batter: 0.18,
        belly: 0.04,
      });
      addStaticMesh(
        staticRoot,
        abutment,
        stoneShade,
        postEndX - dirX * sideSign * 0.06,
        (abutmentTop + abutmentBottom) * 0.5,
        postEndZ - dirZ * sideSign * 0.06,
        yaw,
        0,
        (r - 0.5) * 0.04
      );

      // Stepped timber/stone approach ramp from the abutment to bank center.
      const rampStart = span * 0.5 + 0.02;
      const rampEnd = TILE_SIZE - 0.02;
      const rampRun = Math.max(0.06, rampEnd - rampStart);
      const stepCount = 4;
      const stepDepth = rampRun / stepCount + 0.035;
      for (let s = 0; s < stepCount; s += 1) {
        const tm = (s + 0.5) / stepCount;
        const stepTop =
          deckEndTop -
          0.01 +
          (groundY + 0.025 - (deckEndTop - 0.01)) * tm;
        const distance = rampStart + rampRun * tm;
        const step = createSketchPlank(
          0.82 + r * 0.04,
          0.04,
          stepDepth,
          7800 + s * 17 + Math.round(r * 100)
        );
        addStaticMesh(
          staticRoot,
          step,
          s % 2 === 0 ? stoneSun : terrainKit.oak,
          center.x + dirX * sideSign * distance,
          stepTop - 0.02,
          center.z + dirZ * sideSign * distance,
          yaw + (r - 0.5) * 0.05,
          0,
          (r - 0.5) * 0.035
        );
      }

      for (const side of [-1, 1] as const) {
        const px = postEndX + perpX * side * 0.35;
        const pz = postEndZ + perpZ * side * 0.35;
        const postHeight = 1.05;
        const postBottom = groundY - 0.18;
        const postCenterY = postBottom + postHeight * 0.5;
        const postTopY = postBottom + postHeight;
        const post = createSketchCylinder(0.034, 0.046, postHeight, 6, 3, {
          amplitude: 0.02,
          frequency: 3.2,
          seed: 7400 + Math.round(r * 100) + side * 7,
          lockBottom: false,
        });
        addStaticMesh(
          staticRoot,
          post,
          terrainKit.darkTimber,
          px,
          postCenterY,
          pz,
          r * Math.PI,
          0,
          (r - 0.5) * 0.05
        );
        // Swept suspension rope rising over the post cap.
        addCylinderBetween(
          staticRoot,
          terrainKit.iron,
          px,
          postTopY - 0.03,
          pz,
          px + dirX * 0.16 * inwardSign,
          postTopY - 0.08,
          pz + dirZ * 0.16 * inwardSign,
          0.012,
          7510 + side
        );
      }
    }

    // Sagging hand ropes, lower guard ropes and vertical hangers. A damaged
    // span drops the mid-span ropes so the gap in the deck reads open.
    const segments = 6;
    for (const side of [-1, 1] as const) {
      const sideX = perpX * side * 0.35;
      const sideZ = perpZ * side * 0.35;
      for (let i = 0; i < segments; i += 1) {
        if (damaged && (i === 2 || i === 3)) continue;
        const t0 = i / segments;
        const t1 = (i + 1) / segments;
        const sag0 = 1 - Math.pow(2 * t0 - 1, 2);
        const sag1 = 1 - Math.pow(2 * t1 - 1, 2);
        const x0 = startX + (endX - startX) * t0 + sideX;
        const z0 = startZ + (endZ - startZ) * t0 + sideZ;
        const x1 = startX + (endX - startX) * t1 + sideX;
        const z1 = startZ + (endZ - startZ) * t1 + sideZ;
        addCylinderBetween(
          staticRoot,
          terrainKit.darkTimber,
          x0,
          0.86 - 0.28 * sag0,
          z0,
          x1,
          0.86 - 0.28 * sag1,
          z1,
          0.018,
          7600 + i * 11 + side
        );
        const guard0 = deckTopAt(sag0) + 0.27;
        const guard1 = deckTopAt(sag1) + 0.27;
        addCylinderBetween(
          staticRoot,
          terrainKit.darkTimber,
          x0,
          guard0,
          z0,
          x1,
          guard1,
          z1,
          0.012,
          7650 + i * 13 + side
        );
      }
      for (const t of [0.25, 0.5, 0.75]) {
        if (damaged && t === 0.5) continue;
        const sag = 1 - Math.pow(2 * t - 1, 2);
        const x = startX + (endX - startX) * t + sideX;
        const z = startZ + (endZ - startZ) * t + sideZ;
        addCylinderBetween(
          staticRoot,
          terrainKit.darkTimber,
          x,
          0.86 - 0.28 * sag,
          z,
          x,
          deckTopAt(sag) + 0.27,
          z,
          0.011,
          7700 + Math.round(t * 100) + side,
          false
        );
      }
    }
    if (damaged) {
      // Warm cross-braced closure slats on both approaches; red-orange reads
      // at overview zoom against the grey cliff and blue water.
      for (const [approachX, approachZ, inwardSign] of [
        [startX, startZ, 1],
        [endX, endZ, -1],
      ] as const) {
        const bx = approachX + dirX * inwardSign * 0.42;
        const bz = approachZ + dirZ * inwardSign * 0.42;
        const baseY = deckEndTop + 0.02;
        addCylinderBetween(
          staticRoot,
          terrainKit.terracottaRoof,
          bx - perpX * 0.34,
          baseY + 0.1,
          bz - perpZ * 0.34,
          bx + perpX * 0.34,
          baseY + 0.42,
          bz + perpZ * 0.34,
          0.024,
          7810 + inwardSign,
          false
        );
        addCylinderBetween(
          staticRoot,
          terrainKit.terracottaRoof,
          bx - perpX * 0.34,
          baseY + 0.42,
          bz - perpZ * 0.34,
          bx + perpX * 0.34,
          baseY + 0.1,
          bz + perpZ * 0.34,
          0.024,
          7820 + inwardSign,
          false
        );
      }
    }
    counts.ropeBridges += 1;
  };

  const sync = (world: VillageWorldState, plan: VillagePlan): void => {
    if (disposed) return;
    const backdrop = resolvePlaceBackdrop(world);
    const backdropCapabilities = deriveBackdropCapabilities(backdrop);
    const useAuthoredWaterfalls = backdropCapabilities.authoredWaterfalls;
    const derivedLayout = useAuthoredWaterfalls
      ? null
      : resolvePlaceCliffLayout(world);
    const hasDerivedFeatures =
      backdropCapabilities.authoredCoastFeatures ||
      (world.stairs?.size ?? 0) > 0 ||
      Boolean(
        derivedLayout &&
          (derivedLayout.cliffs.length > 0 ||
            derivedLayout.waterfalls.length > 0)
      );
    const ropeKeys = plan.buildings
      .filter(
        (building) =>
          building.kind === "bridge" &&
          building.bridge?.variant === "rope"
      )
      .map(
        (building) =>
          `${building.x},${building.z}:${building.bridge?.placementId ?? ""}:${building.bridge?.status ?? "open"}`
      )
      .join(";");
    const stairKeys = [...(world.stairs ?? new Map()).entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, stair]) => `${key}:${stair.facing}:${stair.complete ? 1 : 0}`)
      .join(";");
    let terrainKey = `${villageBackdropSignature(backdrop)}:${world.size}:`;
    for (const row of world.terrain) {
      for (const cell of row) terrainKey += `${cell.kind}:${cell.elevation};`;
    }
    const nextSignature = `${terrainKey}|${ropeKeys}|${stairKeys}`;
    if (
      nextSignature === syncSignature &&
      (resourcesReady || !hasDerivedFeatures)
    ) {
      return;
    }
    syncSignature = nextSignature;

    counts.cliffs = 0;
    counts.surf = 0;
    counts.waterfalls = 0;
    counts.stairs = 0;
    counts.ropeBridges = 0;
    surfSites.length = 0;

    clearStatic();
    clearWaterfall();

    if (!hasDerivedFeatures) {
      if (surfMesh) {
        surfMesh.count = 0;
        surfMesh.visible = false;
      }
      return;
    }

    ensureResources();
    if (!kit) return;
    const terrainKit = kit;

    buildCliffs(world, terrainKit, backdrop.cliffFaces);
    buildStairs(world, terrainKit);
    for (const building of plan.buildings) {
      if (
        building.kind !== "bridge" ||
        building.bridge?.variant !== "rope"
      ) {
        continue;
      }
      buildRopeBridge(
        world,
        building.x,
        building.z,
        terrainKit,
        building.bridge.endpointCells,
        building.bridge.span,
        building.bridge.status
      );
    }
    // Cliff rock strata cast through the coarse proxy batch above; stairs and
    // rope-bridge landings are tiny fine-grained pieces that should stay out
    // of the shadow pass too. Keeping the visible root fully non-casting also
    // preserves one merged batch per material.
    staticRoot.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh === true) mesh.castShadow = false;
    });
    mergeStaticGroup(staticRoot, { respectMeshShadowFlags: true });
    mergeStaticGroup(shadowProxyRoot, { respectMeshShadowFlags: true });
    markVillageShadowProxy(shadowProxyRoot);

    // --- Shore foam: small crescent wisps hugging land/water contact plus
    // gentle pool ripples below the waterfall. Open channel water stays clear.
    const size = world.size;
    const addSurfArc = (
      wx: number,
      wz: number,
      radius: number,
      strength: number,
      rotation: number,
      tangentX: number,
      tangentZ: number,
      seed: number
    ): void => {
      if (surfSites.length >= CLIFFSIDE_SURF_POOL) return;
      const r1 = hashCell(Math.floor(wx * 7), Math.floor(wz * 13), seed);
      const r2 = hashCell(Math.floor(wx * 11), Math.floor(wz * 5), seed + 17);
      const r3 = hashCell(Math.floor(wx * 3), Math.floor(wz * 19), seed + 31);
      const driftSpeed = (0.06 + r2 * 0.08) * (r1 > 0.5 ? 1 : -1);
      surfSites.push({
        x: wx,
        y: WATER_SURFACE_Y + 0.004,
        z: wz,
        radius,
        stretchX: 0.86 + r3 * 0.24,
        stretchZ: 0.74 + r1 * 0.22,
        rotation: rotation + (r2 - 0.5) * 0.28,
        phase: r1,
        speed: 0.22 + r3 * 0.16,
        strength,
        driftX: tangentX * driftSpeed,
        driftZ: tangentZ * driftSpeed,
      });
    };

    if (backdropCapabilities.openSeaBackdrop) for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const cell = world.terrain[z]?.[x];
        if (!cell || cell.kind !== "water") continue;
        const [wx, , wz] = gridToWorld(x, z, size, 0);
        for (const [dx, dz] of HILL_EDGE_DIRECTIONS) {
          const kind = neighborKind(world, x + dx, z + dz);
          if (!kind || kind === "water") continue;
          // Arc local +X points toward the bank, broken crests pull back
          // toward open water; drift runs along the shore tangent.
          const rotation = Math.atan2(-dz, dx);
          const radius = 0.24 + hashCell(x * 17 + dx, z * 11 + dz, 0x1a) * 0.13;
          const strength = 0.86 + hashCell(x, z, 0x2b) * 0.24;
          const nudge = 0.33 + hashCell(x * 3, z * 5, 0x4c) * 0.06;
          addSurfArc(
            wx + dx * nudge,
            wz + dz * nudge,
            radius,
            strength,
            rotation,
            -dz,
            dx,
            0x900 + x * 17 + z * 31 + dx * 7 + dz * 13
          );
        }
      }
    }
    const addPoolRipples = (
      zx: number,
      zz: number,
      strength: number,
      seedBase: number
    ): void => {
      const poolCount = 6;
      for (let j = 0; j < poolCount; j += 1) {
        const angle = (j / poolCount) * TAU + 0.35;
        const dist = 0.16 + (j % 3) * 0.12;
        const px = zx + Math.cos(angle) * dist;
        const pz = zz + Math.sin(angle) * dist;
        // Outward-pointing arcs around the plunge pool base.
        const rotation = Math.atan2(-Math.sin(angle), Math.cos(angle));
        addSurfArc(
          px,
          pz,
          0.17 + (j % 2) * 0.05,
          strength * 0.92,
          rotation,
          -Math.sin(angle),
          Math.cos(angle),
          seedBase + j * 7
        );
      }
    };
    if (backdrop.surfZones.length > 0) {
      for (let i = 0; i < backdrop.surfZones.length; i += 1) {
        const zone = backdrop.surfZones[i]!;
        if (zone.id !== "surf-waterfall-pool") continue;
        const cell = world.terrain[zone.z]?.[zone.x];
        if (!cell || cell.kind !== "water") continue;
        const [zx, , zz] = gridToWorld(zone.x, zone.z, size, 0);
        addPoolRipples(zx, zz, zone.strength, 0x9c0 + i * 19);
      }
    }
    counts.surf = surfSites.length;
    if (surfMesh) {
      surfMesh.count = surfSites.length;
      surfMesh.visible = surfSites.length > 0;
    }

    // --- Waterfalls: active while their channel cell is still water.
    if (waterfallMaterial && mistGeometry && mistMaterial) {
      const falls = useAuthoredWaterfalls ? backdrop.waterfalls : [];
      for (const fall of falls) {
        const cell = world.terrain[fall.z]?.[fall.x];
        if (!cell || cell.kind !== "water") continue;
        const [wx, , wz] = gridToWorld(fall.x, fall.z, size, 0);
        let geometry: THREE.BufferGeometry;
        if (useAuthoredWaterfalls) {
          geometry = createWaterfallRibbonGeometry(fall.width, fall.height);
        } else {
          geometry = createCascadeRibbonGeometry(
            world,
            fall as PlaceWaterfall,
            size
          );
        }
        const mesh = new THREE.Mesh(geometry, waterfallMaterial);
        mesh.name = `cliffside-waterfall-${fall.id}`;
        mesh.userData.dynamic = true;
        if (useAuthoredWaterfalls) {
          mesh.position.set(wx, WATER_SURFACE_Y + fall.height, wz);
          mesh.rotation.y = fall.facing - Math.PI / 2;
        }
        mesh.renderOrder = 4;
        mesh.frustumCulled = false;
        waterfallRoot.add(mesh);
        waterfallRibbons.push({ mesh, geometry });
        counts.waterfalls += 1;

        const puffScale = useAuthoredWaterfalls ? 1 : 0.55;
        for (let i = 0; i < 6; i += 1) {
          const puffMesh = new THREE.Mesh(mistGeometry, mistMaterial);
          puffMesh.userData.dynamic = true;
          puffMesh.scale.setScalar(0.001);
          mistRoot.add(puffMesh);
          const angle = (i / 6) * TAU;
          waterfallPuffs.push({
            mesh: puffMesh,
            originX: wx + Math.cos(angle) * 0.2 * puffScale,
            originY: WATER_SURFACE_Y + 0.06,
            originZ: wz + Math.sin(angle) * 0.16 * puffScale,
            radius: (0.16 + (i % 3) * 0.05) * puffScale,
            rise: (0.34 + (i % 2) * 0.14) * puffScale,
            phase: i / 6,
            speed: 0.4 + (i % 3) * 0.1,
            angle,
          });
        }
      }
    }
  };

  const update = (
    _dt: number,
    elapsed: number,
    duskFactor = 0
  ): void => {
    if (disposed) return;
    const time = Number.isFinite(elapsed) ? elapsed : 0;

    if (waterfallMaterial) {
      waterfallMaterial.uniforms.uTime!.value = time;
      const safeDusk = Math.min(1, Math.max(0, duskFactor));
      waterfallMaterial.uniforms.uOpacity!.value =
        0.92 - safeDusk * 0.2;
    }
    if (mistMaterial) {
      mistMaterial.opacity = 0.55 - Math.min(1, Math.max(0, duskFactor)) * 0.12;
    }
    for (let i = 0; i < waterfallPuffs.length; i += 1) {
      const puff = waterfallPuffs[i]!;
      const life = ((time * puff.speed + puff.phase) % 1 + 1) % 1;
      const rise = life * puff.rise;
      const pulse = Math.sin(Math.PI * life);
      puff.mesh.position.set(
        puff.originX + Math.cos(puff.angle + time * 0.5) * 0.08 * life,
        puff.originY + rise,
        puff.originZ + Math.sin(puff.angle + time * 0.5) * 0.08 * life
      );
      const scale = Math.max(0.001, pulse * puff.radius);
      puff.mesh.scale.set(scale * 1.25, scale * 0.72, scale);
    }

    if (surfMesh && surfSiteActive(surfSites.length) && surfMaterial) {
      const safeDusk = Math.min(1, Math.max(0, duskFactor));
      surfMaterial.opacity =
        (0.41 + Math.sin(time * 0.7) * 0.06) * (1 - safeDusk * 0.28);
      for (let i = 0; i < surfSites.length; i += 1) {
        const site = surfSites[i]!;
        const wave =
          ((time * site.speed + site.phase) % 1 + 1) % 1;
        const pulse = Math.sin(Math.PI * wave);
        const scale = site.radius * (0.82 + wave * 0.24) * site.strength;
        surfDummy.position.set(
          site.x + site.driftX * wave,
          site.y + Math.sin(time * 1.2 + site.phase * TAU) * 0.004,
          site.z + site.driftZ * wave
        );
        surfDummy.rotation.set(0, site.rotation, 0);
        surfDummy.scale.set(
          Math.max(0.001, scale * site.stretchX * (0.86 + pulse * 0.14)),
          1,
          Math.max(0.001, scale * site.stretchZ * (0.86 + pulse * 0.14))
        );
        surfDummy.updateMatrix();
        surfMesh.setMatrixAt(i, surfDummy.matrix);
      }
      surfMesh.instanceMatrix.needsUpdate = true;
    }
  };

  const getCounts = (): CliffsideFeatureCounts => ({ ...counts });

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    clearStatic();
    clearWaterfall();
    if (surfMesh) {
      group.remove(surfMesh);
      surfMesh = null;
    }
    surfGeometry?.dispose();
    surfGeometry = null;
    surfMaterial?.dispose();
    surfMaterial = null;
    rockSunMaterial?.dispose();
    rockSunMaterial = null;
    rockShadeMaterial?.dispose();
    rockShadeMaterial = null;
    waterfallMaterial?.dispose();
    waterfallMaterial = null;
    mistGeometry?.dispose();
    mistGeometry = null;
    mistMaterial?.dispose();
    mistMaterial = null;
    kit?.dispose();
    kit = null;
    resourcesReady = false;
    syncSignature = null;
    surfSites.length = 0;
    group.clear();
  };

  const rebuild = (world: VillageWorldState, plan: VillagePlan): void => {
    syncSignature = null;
    sync(world, plan);
  };

  return { group, sync, rebuild, update, getCounts, dispose };
}

function surfSiteActive(count: number): boolean {
  return count > 0;
}
