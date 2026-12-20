/**
 * Sluice & Waterwheel Machinery scene layer for the clean village engine.
 *
 * Plain Three.js, zero React. For every mill building in the resolved plan it
 * mounts a watercolor wooden sluice gate paddle (tagged with
 * `userData.sluiceMillId`), a draining raceway water strip, a fixed pool of
 * subsiding foam puffs, and a coasting wooden waterwheel accent. All motion is
 * driven by `@blocks/core`'s deterministic `millMachinery` state machine so
 * closing the gate lowers the board, drains the raceway, subsides the foam and
 * lets the wheel coast down under its own inertia.
 *
 * Shared geometries/materials are created once per layer and disposed in
 * `dispose()`. Per-frame `update()` only mutates existing transforms, uniforms
 * and opacities; it never allocates Three.js objects or arrays.
 */

import * as THREE from "three";
import {
  MILL_DEFAULT_TIDE_LEVEL,
  createMillMachineryState,
  stepMillMachinery,
  type MillMachineryState,
} from "@blocks/core";

import { gridToWorld, sampleTerrainHeight } from "./buildings";
import { createWashMaterial, washUniforms } from "./paint";
import { resolveWorld, type ResolvedBuilding } from "./resolve";
import type { VillageWorld, VillageWorldState } from "./world";

/** Layer root name used by tests and the scene mount. */
export const SLUICE_LAYER_NAME = "village-sluice-machinery";

/** Fixed pool of watercolor foam puffs per mill. */
export const SLUICE_FOAM_POOL = 8;

/** Watercolor palette for the sluice assembly. */
export const SLUICE_WOOD_COLOR = "#b88a5e";
export const SLUICE_WOOD_DARK_COLOR = "#7d5a3d";
export const SLUICE_WOOD_LIGHT_COLOR = "#cfa77a";
export const SLUICE_STONE_COLOR = "#a39c8c";
export const SLUICE_IRON_COLOR = "#4a4239";
export const SLUICE_WATER_COLOR = "#5f9a92";
export const SLUICE_WATER_FOAM_COLOR = "#f3ecd9";
export const SLUICE_FOAM_COLOR = "#f6f0e1";

/** Local offset of the sluice gate / raceway assembly from the mill anchor. */
export const SLUICE_GATE_OFFSET: readonly [number, number, number] = [
  0.82, 0, 0.32,
];
/** Gate panel travel relative to the gate frame (in gate local space). */
export const SLUICE_GATE_PANEL_CLOSED_Y = -0.14;
export const SLUICE_GATE_PANEL_OPEN_Y = 0.22;
/** Raceway water strip geometry span in gate local space. */
export const SLUICE_RACEWAY_START_Z = 0.1;
export const SLUICE_RACEWAY_LENGTH = 0.76;
export const SLUICE_WATER_Y = 0.056;
/** Waterwheel axle local position inside the raceway assembly. */
export const SLUICE_WHEEL_POSITION: readonly [number, number, number] = [
  0, 0.36, 0.68,
];

const TAU = Math.PI * 2;

export type SluiceWorldSource = VillageWorld | VillageWorldState;
export type SluiceSurfaceSampler = (worldX: number, worldZ: number) => number;
export type SluiceSurfaceY = number | SluiceSurfaceSampler;

export interface SluiceMachineryLayer {
  rebuild(world: SluiceWorldSource, surfaceY?: SluiceSurfaceY): void;
  update(dt: number, tideLevel?: number): void;
  toggleAt(millId: string): boolean | null;
  getInteractiveMeshes(): THREE.Mesh[];
  getState(millId: string): MillMachineryState | null;
  dispose(): void;
}

const SLUICE_WATER_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SLUICE_WATER_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uFoamColor;
  uniform float uTime;
  uniform float uLevel;
  uniform float uOpacity;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.66, 34.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(122.71, 311.7)), u.y),
      u.y
    );
  }

  void main() {
    float level = clamp(uLevel, 0.0, 1.0);
    // Flowing pigment streaks travel down the raceway from sluice to wheel.
    float flow = vUv.y * 7.0 - uTime * (0.32 + 0.58 * level);
    float ripple = vnoise(vec2(vUv.x * 7.5, flow));
    float streak = smoothstep(
      0.56,
      0.84,
      vnoise(vec2(vUv.x * 15.0 + 2.3, flow * 1.55))
    );
    float edge =
      smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
    float frontReach = 0.22 + 0.78 * level;
    float front = 1.0 - smoothstep(frontReach - 0.12, frontReach, vUv.y);
    vec3 color = mix(uColor, uFoamColor, streak * 0.42 + (ripple - 0.5) * 0.12);
    color *= 0.92 + 0.12 * ripple;
    float alpha = edge * front * uOpacity * (0.62 + 0.28 * ripple);
    if (alpha < 0.012) discard;
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

function createRacewayWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "sluice-raceway-water",
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(SLUICE_WATER_COLOR) },
      uFoamColor: { value: new THREE.Color(SLUICE_WATER_FOAM_COLOR) },
      uTime: { value: 0 },
      uLevel: { value: 1 },
      uOpacity: { value: 0.8 },
    },
    vertexShader: SLUICE_WATER_VERTEX,
    fragmentShader: SLUICE_WATER_FRAGMENT,
  });
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function readWorldState(source: SluiceWorldSource): VillageWorldState | null {
  if (!source || typeof source !== "object") return null;
  if ("getState" in source && typeof source.getState === "function") {
    return source.getState();
  }
  return source as VillageWorldState;
}

/** Structural check so this module also works before `"mill"` joins the plan union. */
function isMillBuilding(building: ResolvedBuilding): boolean {
  return (building as { kind: string }).kind === "mill";
}

function sampleSurfaceY(
  surfaceY: SluiceSurfaceY | undefined,
  state: VillageWorldState,
  building: ResolvedBuilding,
  worldX: number,
  worldZ: number
): number {
  if (typeof surfaceY === "number" && Number.isFinite(surfaceY)) {
    return surfaceY;
  }
  if (typeof surfaceY === "function") {
    const sampled = surfaceY(worldX, worldZ);
    if (Number.isFinite(sampled)) return sampled;
  }
  const fallback = sampleTerrainHeight(state, building.x, building.z);
  return Number.isFinite(fallback) ? fallback : 0;
}

interface FoamSeed {
  phase: number;
  lateral: number;
  speed: number;
  size: number;
  lift: number;
}

interface FoamPuffRuntime {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  seed: FoamSeed;
}

interface MillRuntime {
  key: string;
  millId: string;
  group: THREE.Group;
  gatePaddle: THREE.Mesh;
  waterMesh: THREE.Mesh;
  waterMaterial: THREE.ShaderMaterial;
  wheel: THREE.Group;
  foam: FoamPuffRuntime[];
  ownedMaterials: THREE.Material[];
  state: MillMachineryState;
  elapsed: number;
}

interface SharedResources {
  geometries: {
    unitBox: THREE.BoxGeometry;
    waterStrip: THREE.PlaneGeometry;
    foamPuff: THREE.IcosahedronGeometry;
    wheelRim: THREE.TorusGeometry;
    wheelHub: THREE.CylinderGeometry;
  };
  materials: {
    wood: THREE.MeshStandardMaterial;
    woodDark: THREE.MeshStandardMaterial;
    woodLight: THREE.MeshStandardMaterial;
    stone: THREE.MeshStandardMaterial;
    iron: THREE.MeshStandardMaterial;
  };
  dispose(): void;
}

function createSharedResources(): SharedResources {
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const waterStrip = new THREE.PlaneGeometry(0.3, 1, 1, 4);
  waterStrip.rotateX(-Math.PI / 2);
  const foamPuff = new THREE.IcosahedronGeometry(1, 1);
  const wheelRim = new THREE.TorusGeometry(0.238, 0.017, 5, 16);
  const wheelHub = new THREE.CylinderGeometry(0.052, 0.052, 0.09, 8);
  wheelHub.rotateX(Math.PI / 2);

  const materials = {
    wood: createWashMaterial(SLUICE_WOOD_COLOR, washUniforms, {
      roughness: 0.92,
      metalness: 0.02,
      surfaceStyle: "timber",
      hatchStrength: 0.3,
    }),
    woodDark: createWashMaterial(SLUICE_WOOD_DARK_COLOR, washUniforms, {
      roughness: 0.92,
      metalness: 0.02,
      surfaceStyle: "timber",
      hatchStrength: 0.3,
    }),
    woodLight: createWashMaterial(SLUICE_WOOD_LIGHT_COLOR, washUniforms, {
      roughness: 0.92,
      metalness: 0.02,
      surfaceStyle: "timber",
      hatchStrength: 0.3,
    }),
    stone: createWashMaterial(SLUICE_STONE_COLOR, washUniforms, {
      roughness: 0.94,
      metalness: 0.01,
      surfaceStyle: "stone",
      hatchStrength: 0.35,
    }),
    iron: createWashMaterial(SLUICE_IRON_COLOR, washUniforms, {
      roughness: 0.72,
      metalness: 0.24,
      hatchStrength: 0.3,
    }),
  };

  const geometries: SharedResources["geometries"] = {
    unitBox,
    waterStrip,
    foamPuff,
    wheelRim,
    wheelHub,
  };
  const materialList: THREE.Material[] = [
    materials.wood,
    materials.woodDark,
    materials.woodLight,
    materials.stone,
    materials.iron,
  ];
  let disposed = false;

  return {
    geometries,
    materials,
    dispose() {
      if (disposed) return;
      disposed = true;
      unitBox.dispose();
      waterStrip.dispose();
      foamPuff.dispose();
      wheelRim.dispose();
      wheelHub.dispose();
      for (let i = 0; i < materialList.length; i += 1) {
        materialList[i]!.dispose();
      }
    },
  };
}

function addBox(
  parent: THREE.Object3D,
  geometry: THREE.BoxGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  scaleX: number,
  scaleY: number,
  scaleZ: number,
  rotationZ = 0
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(scaleX, scaleY, scaleZ);
  if (rotationZ !== 0) mesh.rotation.z = rotationZ;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function buildGateFrame(
  gate: THREE.Group,
  shared: SharedResources
): void {
  const { unitBox } = shared.geometries;
  const { wood, woodDark, woodLight, stone, iron } = shared.materials;

  // Stone sill and timber trough floor running under the wheel.
  addBox(gate, unitBox, stone, 0, 0.028, 0, 0.58, 0.056, 0.2);
  addBox(gate, unitBox, woodDark, 0, 0.022, 0.48, 0.36, 0.03, 0.82);
  addBox(gate, unitBox, wood, -0.18, 0.056, 0.48, 0.06, 0.075, 0.84);
  addBox(gate, unitBox, woodLight, 0.18, 0.056, 0.48, 0.06, 0.075, 0.84);
  addBox(gate, unitBox, wood, 0, 0.06, 0.9, 0.42, 0.072, 0.055);

  // Gate posts on stone footings, lintel and peeling cap board.
  addBox(gate, unitBox, stone, -0.25, 0.07, 0, 0.12, 0.14, 0.19);
  addBox(gate, unitBox, stone, 0.25, 0.07, 0, 0.12, 0.14, 0.19);
  addBox(gate, unitBox, wood, -0.25, 0.31, 0, 0.085, 0.58, 0.14);
  addBox(gate, unitBox, woodLight, 0.25, 0.31, 0, 0.085, 0.58, 0.14);
  addBox(gate, unitBox, woodDark, 0, 0.6, 0, 0.64, 0.075, 0.15);
  addBox(gate, unitBox, wood, 0, 0.655, 0.01, 0.72, 0.036, 0.2);
  addBox(gate, unitBox, woodDark, 0, 0.34, -0.06, 0.46, 0.045, 0.06);

  // Iron guide rails the gate board slides along.
  addBox(gate, unitBox, iron, -0.185, 0.34, 0.072, 0.018, 0.44, 0.022);
  addBox(gate, unitBox, iron, 0.185, 0.34, 0.072, 0.018, 0.44, 0.022);
}

function buildWaterwheel(
  wheel: THREE.Group,
  shared: SharedResources
): void {
  const { unitBox, wheelRim, wheelHub } = shared.geometries;
  const { wood, woodDark, woodLight, iron } = shared.materials;

  const hub = new THREE.Mesh(wheelHub, iron);
  hub.castShadow = true;
  hub.receiveShadow = true;
  wheel.add(hub);

  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * TAU;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    addBox(
      wheel,
      unitBox,
      i % 2 === 0 ? wood : woodLight,
      cos * 0.118,
      sin * 0.118,
      0,
      0.236,
      0.028,
      0.03,
      angle
    );
  }

  const rim = new THREE.Mesh(wheelRim, woodDark);
  rim.castShadow = true;
  rim.receiveShadow = true;
  wheel.add(rim);

  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * TAU + TAU / 16;
    addBox(
      wheel,
      unitBox,
      i % 3 === 0 ? woodDark : woodLight,
      Math.cos(angle) * 0.268,
      Math.sin(angle) * 0.268,
      0,
      0.046,
      0.115,
      0.11,
      angle
    );
  }
}

function buildMillRuntime(
  building: ResolvedBuilding,
  millId: string,
  key: string,
  position: THREE.Vector3,
  rotationY: number,
  shared: SharedResources
): MillRuntime {
  const group = new THREE.Group();
  group.name = `sluice-mill-${millId}`;
  group.position.copy(position);
  group.rotation.y = rotationY;

  const state = createMillMachineryState(true);
  const ownedMaterials: THREE.Material[] = [];

  // Gate frame + wooden paddle. The paddle itself is the interactive mesh:
  // raycasts in `scene.ts` read `userData.sluiceMillId` and call `toggleAt`.
  const gate = new THREE.Group();
  gate.name = `sluice-gate-${millId}`;
  gate.position.set(
    SLUICE_GATE_OFFSET[0],
    SLUICE_GATE_OFFSET[1],
    SLUICE_GATE_OFFSET[2]
  );
  group.add(gate);
  buildGateFrame(gate, shared);

  const gatePaddle = new THREE.Mesh(shared.geometries.unitBox, shared.materials.wood);
  gatePaddle.name = `sluice-paddle-${millId}`;
  gatePaddle.scale.set(0.37, 0.34, 0.06);
  gatePaddle.position.set(
    0,
    SLUICE_GATE_PANEL_CLOSED_Y +
      state.gateHeight *
        (SLUICE_GATE_PANEL_OPEN_Y - SLUICE_GATE_PANEL_CLOSED_Y),
    0
  );
  gatePaddle.castShadow = true;
  gatePaddle.receiveShadow = true;
  gatePaddle.userData.sluiceMillId = millId;
  gatePaddle.userData.sluiceGate = true;
  gate.add(gatePaddle);

  // Raceway: water strip, wheel accent and pooled foam puffs.
  const raceway = new THREE.Group();
  raceway.name = `sluice-raceway-${millId}`;
  raceway.position.set(
    SLUICE_GATE_OFFSET[0],
    SLUICE_GATE_OFFSET[1],
    SLUICE_GATE_OFFSET[2]
  );
  group.add(raceway);

  const waterMaterial = createRacewayWaterMaterial();
  ownedMaterials.push(waterMaterial);
  const waterMesh = new THREE.Mesh(shared.geometries.waterStrip, waterMaterial);
  waterMesh.name = `sluice-raceway-water-${millId}`;
  const initialLength =
    SLUICE_RACEWAY_LENGTH * (0.16 + 0.84 * state.waterLevel);
  waterMesh.position.set(
    0,
    SLUICE_WATER_Y,
    SLUICE_RACEWAY_START_Z + initialLength * 0.5
  );
  waterMesh.scale.set(1, 1, initialLength);
  waterMesh.visible = state.waterLevel > 0.004;
  waterMesh.renderOrder = 1;
  waterMesh.receiveShadow = false;
  waterMesh.castShadow = false;
  raceway.add(waterMesh);

  const wheel = new THREE.Group();
  wheel.name = `sluice-waterwheel-${millId}`;
  wheel.position.set(
    SLUICE_WHEEL_POSITION[0],
    SLUICE_WHEEL_POSITION[1],
    SLUICE_WHEEL_POSITION[2]
  );
  wheel.rotation.z = -state.wheelAngle;
  raceway.add(wheel);
  buildWaterwheel(wheel, shared);

  const seedRand = mulberry32(hashString(millId) ^ 0x51a7c0de);
  const foam: FoamPuffRuntime[] = [];
  for (let i = 0; i < SLUICE_FOAM_POOL; i += 1) {
    const seed: FoamSeed = {
      phase: seedRand(),
      lateral: (seedRand() - 0.5) * 0.22,
      speed: 0.32 + seedRand() * 0.36,
      size: 0.042 + seedRand() * 0.044,
      lift: 0.035 + seedRand() * 0.055,
    };
    const material = createWashMaterial(SLUICE_FOAM_COLOR, washUniforms, {
      transparent: true,
      opacity: 0,
      roughness: 0.95,
      metalness: 0,
      depthWrite: false,
      hatchStrength: 0.2,
    });
    ownedMaterials.push(material);
    const mesh = new THREE.Mesh(shared.geometries.foamPuff, material);
    mesh.name = `sluice-foam-${millId}-${i}`;
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    raceway.add(mesh);
    foam.push({ mesh, material, seed });
  }

  return {
    key,
    millId,
    group,
    gatePaddle,
    waterMesh,
    waterMaterial,
    wheel,
    foam,
    ownedMaterials,
    state,
    elapsed: 0,
  };
}

function disposeRuntimeResources(runtime: MillRuntime): void {
  runtime.group.removeFromParent();
  runtime.group.clear();
  for (let i = 0; i < runtime.ownedMaterials.length; i += 1) {
    runtime.ownedMaterials[i]!.dispose();
  }
  runtime.ownedMaterials.length = 0;
  runtime.foam.length = 0;
}

/**
 * Creates the sluice & waterwheel machinery layer and attaches its root group
 * to `scene`. Call `rebuild` whenever the world plan changes, `update` each
 * frame with the tide level, and `dispose` when unmounting the scene.
 */
export function createSluiceMachineryLayer(
  scene: THREE.Object3D
): SluiceMachineryLayer {
  const group = new THREE.Group();
  group.name = SLUICE_LAYER_NAME;
  scene.add(group);

  const shared = createSharedResources();
  const runtimes: MillRuntime[] = [];
  const runtimesById = new Map<string, MillRuntime>();
  const interactiveMeshes: THREE.Mesh[] = [];
  // Reused each frame so stepping options never allocate.
  const stepOptions = { tideLevel: MILL_DEFAULT_TIDE_LEVEL };
  const positionScratch = new THREE.Vector3();

  let disposed = false;

  const removeRuntime = (runtime: MillRuntime): void => {
    runtime.group.removeFromParent();
    disposeRuntimeResources(runtime);
    if (runtimesById.get(runtime.millId) === runtime) {
      runtimesById.delete(runtime.millId);
    }
    const meshIndex = interactiveMeshes.indexOf(runtime.gatePaddle);
    if (meshIndex >= 0) interactiveMeshes.splice(meshIndex, 1);
  };

  const clearRuntimes = (): void => {
    for (let i = runtimes.length - 1; i >= 0; i -= 1) {
      removeRuntime(runtimes[i]!);
    }
    runtimes.length = 0;
    interactiveMeshes.length = 0;
  };

  const rebuild = (
    world: SluiceWorldSource,
    surfaceY?: SluiceSurfaceY
  ): void => {
    if (disposed) return;
    const state = readWorldState(world);
    if (!state) {
      clearRuntimes();
      return;
    }

    const plan = resolveWorld(state);
    const size = state.size;
    const wantedKeys = new Set<string>();

    for (let i = 0; i < plan.buildings.length; i += 1) {
      const building = plan.buildings[i]!;
      if (!isMillBuilding(building)) continue;

      const millId = building.id;
      const key = `${state.seed}:${millId}`;
      if (wantedKeys.has(key)) continue;
      wantedKeys.add(key);

      const [wx, , wz] = gridToWorld(building.x, building.z, size, 0);
      const wy = sampleSurfaceY(surfaceY, state, building, wx, wz);
      const rotationY = Math.PI / 2 - building.facing;

      const existing = runtimesById.get(millId);
      if (existing && existing.key === key) {
        existing.group.position.set(wx, wy, wz);
        existing.group.rotation.y = rotationY;
        continue;
      }

      positionScratch.set(wx, wy, wz);
      const runtime = buildMillRuntime(
        building,
        millId,
        key,
        positionScratch,
        rotationY,
        shared
      );
      runtimes.push(runtime);
      runtimesById.set(millId, runtime);
      interactiveMeshes.push(runtime.gatePaddle);
      group.add(runtime.group);
    }

    // Drop mills that no longer exist in the plan (or whose seed changed).
    for (let i = runtimes.length - 1; i >= 0; i -= 1) {
      const runtime = runtimes[i]!;
      if (wantedKeys.has(runtime.key)) continue;
      runtimes.splice(i, 1);
      removeRuntime(runtime);
    }
  };

  const update = (dt: number, tideLevel?: number): void => {
    if (disposed) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    stepOptions.tideLevel =
      tideLevel !== undefined ? tideLevel : MILL_DEFAULT_TIDE_LEVEL;

    for (let i = 0; i < runtimes.length; i += 1) {
      const runtime = runtimes[i]!;
      runtime.elapsed += safeDt;
      const nextState = stepMillMachinery(runtime.state, safeDt, stepOptions);
      runtime.state = nextState;

      // Gate paddle drops when closing and lifts when opening.
      runtime.gatePaddle.position.y =
        SLUICE_GATE_PANEL_CLOSED_Y +
        nextState.gateHeight *
          (SLUICE_GATE_PANEL_OPEN_Y - SLUICE_GATE_PANEL_CLOSED_Y);

      // Raceway water strip drains / refills with the core water level.
      const water = runtime.waterMesh;
      const waterVisible = nextState.waterLevel > 0.004;
      water.visible = waterVisible;
      if (waterVisible) {
        const length =
          SLUICE_RACEWAY_LENGTH * (0.16 + 0.84 * nextState.waterLevel);
        water.position.set(
          0,
          SLUICE_WATER_Y,
          SLUICE_RACEWAY_START_Z + length * 0.5
        );
        water.scale.set(1, 1, length);
        runtime.waterMaterial.uniforms.uTime!.value = runtime.elapsed;
        runtime.waterMaterial.uniforms.uLevel!.value = nextState.waterLevel;
        runtime.waterMaterial.uniforms.uOpacity!.value = Math.min(
          0.92,
          0.24 + nextState.waterLevel * 0.68
        );
      }

      // Wheel coasts down or spins back up with the core wheel angle.
      runtime.wheel.rotation.z = -nextState.wheelAngle;

      // Pooled foam puffs rise with flow and subside to hidden as it stops.
      const foam = nextState.foamIntensity;
      for (let puffIndex = 0; puffIndex < runtime.foam.length; puffIndex += 1) {
        const puff = runtime.foam[puffIndex]!;
        const mesh = puff.mesh;
        if (foam <= 0.004) {
          if (mesh.visible) mesh.visible = false;
          continue;
        }
        const seed = puff.seed;
        const phase =
          (seed.phase + runtime.elapsed * seed.speed * (0.35 + foam * 0.65)) %
          1;
        const wave = Math.sin(phase * TAU);
        const swell = 0.65 + 0.35 * Math.sin(phase * TAU + puffIndex * 1.7);
        const puffScale = seed.size * foam * (0.55 + 0.75 * swell);
        const puffVisible = puffScale > 0.002;
        if (mesh.visible !== puffVisible) mesh.visible = puffVisible;
        if (!puffVisible) continue;
        mesh.position.set(
          seed.lateral * (0.5 + 0.5 * Math.sin(phase * 4.2 + puffIndex)),
          SLUICE_WATER_Y +
            0.03 +
            seed.lift * (0.4 + 0.6 * wave) +
            foam * 0.012,
          SLUICE_RACEWAY_START_Z +
            0.08 +
            phase * (SLUICE_RACEWAY_LENGTH - 0.1)
        );
        mesh.scale.setScalar(puffScale);
        puff.material.opacity = Math.min(0.84, foam * (0.34 + 0.5 * swell));
      }
    }
  };

  const toggleAt = (millId: string): boolean | null => {
    if (disposed) return null;
    const runtime = runtimesById.get(millId);
    if (!runtime) return null;
    const nextOpen = !runtime.state.sluiceOpen;
    runtime.state = { ...runtime.state, sluiceOpen: nextOpen };
    return nextOpen;
  };

  const getInteractiveMeshes = (): THREE.Mesh[] => interactiveMeshes;

  const getState = (millId: string): MillMachineryState | null => {
    if (disposed) return null;
    return runtimesById.get(millId)?.state ?? null;
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    clearRuntimes();
    runtimesById.clear();
    group.removeFromParent();
    group.clear();
    shared.dispose();
  };

  return {
    rebuild,
    update,
    toggleAt,
    getInteractiveMeshes,
    getState,
    dispose,
  };
}
