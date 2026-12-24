/**
 * Ambient nature layer for the clean watercolor storybook village engine:
 * paper-fold swallows gliding above the island, dusk fireflies drifting over
 * meadow and bank cells, and a soft, slowly wandering wind.
 *
 * Plain Three.js, zero React. Every geometry and material is allocated once in
 * `createAtmosphereLayer` and disposed together in `dispose()`.
 */

import * as THREE from "three";

import { resolvePlaceBackdrop } from "./villageEnvironment";
import { TILE_SIZE, gridToWorld } from "./buildings";
import type { VillagePlan } from "./resolve";
import { mulberry32 } from "./rng";
import {
  DEFAULT_VILLAGE_SEASON,
  SEASON_WIND_SCALE,
  createSeasonBlend,
  stepSeasonBlend,
  type SeasonBlend,
  type VillageSeason,
} from "./seasonVisuals";
import { GRID_SIZE } from "./world";
import type { VillageWorldState } from "./world";

export interface WindState {
  /** Unit X component of the wind direction in world space. */
  x: number;
  /** Unit Z component of the wind direction in world space. */
  z: number;
  /** Gentle wind strength, oscillating between 0.55 and 1.15. */
  strength: number;
}

export interface AtmosphereLayer {
  group: THREE.Group;
  wind: WindState;
  duskFactor: number;
  sync(world: VillageWorldState, plan: VillagePlan): void;
  update(
    dt: number,
    elapsed: number,
    targetDusk: boolean,
    season?: VillageSeason
  ): void;
  dispose(): void;
}

const SWALLOW_COUNT = 5;
const GULL_COUNT = 3;
const FIREFLY_COUNT = 22;
export const ATMOSPHERE_SPRAY_POOL = 22;

const SWALLOW_SLATE = "#596672";
const SWALLOW_CREAM = "#f5eee2";
const GULL_WING = "#88949b";
const SPRAY_CREAM = "#f8f3e8";
const FIREFLY_AMBER = "#f9d67a";

const FIREFLY_DAY_THRESHOLD = 0.2;
const FIREFLY_RADIUS = 0.045;

const GOLDEN_ANGLE = 2.399963229728653;

interface Swallow {
  root: THREE.Group;
  wingLeft: THREE.Mesh;
  wingRight: THREE.Mesh;
  figureEight: boolean;
  phase: number;
  speed: number;
  radiusX: number;
  radiusZ: number;
  flapPhase: number;
  flapSpeed: number;
  bobSpeed: number;
  bobPhase: number;
}

interface Gull {
  root: THREE.Group;
  wingLeft: THREE.Mesh;
  wingRight: THREE.Mesh;
  figureEight: boolean;
  phase: number;
  speed: number;
  radiusX: number;
  radiusZ: number;
  baseY: number;
  flapPhase: number;
  flapSpeed: number;
  bobSpeed: number;
  bobPhase: number;
}

interface SprayMote {
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  phase: number;
  speed: number;
  radius: number;
  driftX: number;
  driftZ: number;
}

interface Firefly {
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  phase: number;
  speed: number;
  radius: number;
  pulseSpeed: number;
  pulsePhase: number;
}

function hashSprayAngle(index: number, seed: number): number {
  let h = Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(seed ^ 0x51ed270b, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h >>> 0) / 4294967296) * Math.PI * 2;
}

export function createAtmosphereLayer(
  worldSize: number = GRID_SIZE
): AtmosphereLayer {
  const group = new THREE.Group();
  group.name = "village-atmosphere";

  const swallowsRoot = new THREE.Group();
  swallowsRoot.name = "atmosphere-swallows";
  const gullsRoot = new THREE.Group();
  gullsRoot.name = "atmosphere-cliffside-gulls";
  gullsRoot.visible = false;
  const sprayRoot = new THREE.Group();
  sprayRoot.name = "atmosphere-cliffside-spray";
  const firefliesRoot = new THREE.Group();
  firefliesRoot.name = "atmosphere-fireflies";
  group.add(swallowsRoot, gullsRoot, sprayRoot, firefliesRoot);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeometry = <T extends THREE.BufferGeometry>(geometry: T): T => {
    geometries.push(geometry);
    return geometry;
  };
  const trackMaterial = <T extends THREE.Material>(material: T): T => {
    materials.push(material);
    return material;
  };

  // --- Pooled geometries & materials --------------------------------------
  const swallowSlateMaterial = trackMaterial(
    new THREE.MeshStandardMaterial({
      color: SWALLOW_SLATE,
      roughness: 0.95,
      metalness: 0,
      side: THREE.DoubleSide,
      flatShading: true,
    })
  );
  const swallowCreamMaterial = trackMaterial(
    new THREE.MeshStandardMaterial({
      color: SWALLOW_CREAM,
      roughness: 0.96,
      metalness: 0,
    })
  );
  const gullWingMaterial = trackMaterial(
    new THREE.MeshStandardMaterial({
      color: GULL_WING,
      roughness: 0.95,
      metalness: 0,
      side: THREE.DoubleSide,
      flatShading: true,
    })
  );

  // Swallow wing: a graceful multi-segment swept arc extending along +X.
  const swallowWingGeometry = trackGeometry(new THREE.BufferGeometry());
  swallowWingGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        // Root leading & trailing
        0, 0, 0.045,
        0, -0.004, -0.05,
        // Mid-wing lifted elbow
        0.11, 0.022, 0.032,
        0.09, 0.008, -0.055,
        // Swept tapering tip
        0.25, -0.012, -0.035,
      ],
      3
    )
  );
  swallowWingGeometry.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3]);
  swallowWingGeometry.computeVertexNormals();
  swallowWingGeometry.computeBoundingSphere();

  // Gull wing: longer arched coastal glide wing with swept-back primary tip.
  const gullWingGeometry = trackGeometry(new THREE.BufferGeometry());
  gullWingGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        // Root leading & trailing
        0, 0, 0.055,
        0, -0.006, -0.06,
        // Inner arm wing lifted gently
        0.14, 0.036, 0.042,
        0.12, 0.016, -0.068,
        // Outer wrist tapering backward
        0.26, 0.014, -0.008,
        0.22, -0.004, -0.072,
        // Delicate gull primary tip
        0.38, -0.032, -0.088,
      ],
      3
    )
  );
  gullWingGeometry.setIndex([
    0, 2, 1,
    1, 2, 3,
    2, 4, 3,
    3, 4, 5,
    4, 6, 5,
  ]);
  gullWingGeometry.computeVertexNormals();
  gullWingGeometry.computeBoundingSphere();

  // Sleek tapered body geometry aligned along +Z (head at +Z, tail at -Z)
  // so swallows and gulls read as painterly silhouettes instead of capsules.
  const swallowBellyGeometry = trackGeometry(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.001, -0.11), // tail tip
        new THREE.Vector2(0.014, -0.065), // tail base
        new THREE.Vector2(0.024, -0.01), // mid body
        new THREE.Vector2(0.022, 0.035), // chest
        new THREE.Vector2(0.014, 0.068), // head
        new THREE.Vector2(0.002, 0.092), // beak tip
      ],
      7
    ).rotateX(Math.PI / 2)
  );
  swallowBellyGeometry.computeVertexNormals();
  swallowBellyGeometry.computeBoundingSphere();

  const fireflyGeometry = trackGeometry(
    new THREE.SphereGeometry(FIREFLY_RADIUS, 8, 6)
  );

  const sprayGeometry = trackGeometry(new THREE.SphereGeometry(0.042, 6, 4));
  const sprayMaterial = trackMaterial(
    new THREE.MeshBasicMaterial({
      color: SPRAY_CREAM,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    })
  );
  const sprayMesh = new THREE.InstancedMesh(
    sprayGeometry,
    sprayMaterial,
    ATMOSPHERE_SPRAY_POOL
  );
  sprayMesh.name = "atmosphere-spray-motes";
  sprayMesh.count = 0;
  sprayMesh.visible = false;
  sprayMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sprayMesh.renderOrder = 4;
  sprayMesh.userData.dynamic = true;
  sprayMesh.frustumCulled = false;
  sprayRoot.add(sprayMesh);
  const sprayDummy = new THREE.Object3D();
  const spraySites: SprayMote[] = [];

  // --- Wind ----------------------------------------------------------------
  const wind: WindState = { x: 1, z: 0, strength: 0.85 };

  const updateWind = (elapsed: number): void => {
    const angle =
      0.6 + elapsed * 0.11 + Math.sin(elapsed * 0.047 + 1.2) * 0.9;
    wind.x = Math.cos(angle);
    wind.z = Math.sin(angle);
    wind.strength =
      0.85 +
      0.3 * Math.sin(elapsed * 0.19 + Math.sin(elapsed * 0.061 + 0.4) * 1.3);
  };
  updateWind(0);

  // --- Paper-fold swallows (5) ---------------------------------------------
  const swallows: Swallow[] = [];
  for (let i = 0; i < SWALLOW_COUNT; i += 1) {
    const root = new THREE.Group();
    root.name = `atmosphere-swallow-${i}`;
    root.rotation.order = "YXZ";
    root.position.set(0, 5.2, 0);

    const wingRight = new THREE.Mesh(swallowWingGeometry, swallowSlateMaterial);
    const wingLeft = new THREE.Mesh(swallowWingGeometry, swallowSlateMaterial);
    wingLeft.scale.x = -1;

    const belly = new THREE.Mesh(swallowBellyGeometry, swallowCreamMaterial);
    belly.scale.set(0.8, 0.55, 1.7);
    belly.position.set(0, -0.006, 0.01);

    root.add(wingRight, wingLeft, belly);
    swallowsRoot.add(root);

    const figureEight = i === 1 || i === 3;
    swallows.push({
      root,
      wingLeft,
      wingRight,
      figureEight,
      phase: i * 1.37 + 0.35,
      speed: 0.16 + (i % 3) * 0.035,
      radiusX: figureEight
        ? 0.27 + (i % 2) * 0.02
        : 0.29 + (i % 3) * 0.025,
      radiusZ: figureEight
        ? 0.21 + (i % 2) * 0.02
        : 0.26 + (i % 2) * 0.025,
      flapPhase: i * 2.13 + 0.4,
      flapSpeed: 4.4 + (i % 3) * 0.75,
      bobSpeed: 0.27 + (i % 3) * 0.045,
      bobPhase: i * 1.71 + 0.2,
    });
  }

  // --- Cliffside gulls (3) --------------------------------------------------
  const gulls: Gull[] = [];
  for (let i = 0; i < GULL_COUNT; i += 1) {
    const root = new THREE.Group();
    root.name = `atmosphere-gull-${i}`;
    root.rotation.order = "YXZ";
    root.scale.setScalar(1.55);
    root.position.set(0, 4.4, 0);

    // Use the arched coastal gull wings with a slim tapered silhouette.
    const wingRight = new THREE.Mesh(gullWingGeometry, gullWingMaterial);
    const wingLeft = new THREE.Mesh(gullWingGeometry, gullWingMaterial);
    wingLeft.scale.x = -1;
    const belly = new THREE.Mesh(swallowBellyGeometry, swallowCreamMaterial);
    belly.scale.set(0.95, 0.8, 1.35);
    belly.position.set(0, -0.006, 0.005);
    root.add(wingRight, wingLeft, belly);
    gullsRoot.add(root);

    const figureEight = i === 1;
    gulls.push({
      root,
      wingLeft,
      wingRight,
      figureEight,
      phase: i * 2.1 + 0.7,
      speed: 0.095 + i * 0.018,
      radiusX: figureEight ? 0.2 : 0.27 + i * 0.02,
      radiusZ: figureEight ? 0.17 : 0.21 + i * 0.025,
      baseY: 3.6 + i * 0.5,
      flapPhase: i * 1.7 + 0.35,
      flapSpeed: 2.8 + i * 0.4,
      bobSpeed: 0.21 + i * 0.04,
      bobPhase: i * 1.3 + 0.2,
    });
  }

  // --- Dusk fireflies (22) -------------------------------------------------
  // Pooled into one InstancedMesh: brightness pulse rides per-instance scale so
  // the whole dusk swarm costs a single draw call.
  const fireflyMaterial = trackMaterial(
    new THREE.MeshBasicMaterial({
      color: FIREFLY_AMBER,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const fireflyMesh = new THREE.InstancedMesh(
    fireflyGeometry,
    fireflyMaterial,
    FIREFLY_COUNT
  );
  fireflyMesh.name = "atmosphere-fireflies";
  fireflyMesh.count = FIREFLY_COUNT;
  fireflyMesh.visible = false;
  fireflyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fireflyMesh.renderOrder = 3;
  fireflyMesh.userData.dynamic = true;
  fireflyMesh.frustumCulled = false;
  firefliesRoot.add(fireflyMesh);
  const fireflyDummy = new THREE.Object3D();
  const fireflies: Firefly[] = [];
  for (let i = 0; i < FIREFLY_COUNT; i += 1) {
    const initialAngle = i * GOLDEN_ANGLE + 0.4;
    const initialRadius = 0.6 + (i % 4) * 0.32;
    fireflies.push({
      anchorX: Math.cos(initialAngle) * initialRadius,
      anchorY: 0,
      anchorZ: Math.sin(initialAngle) * initialRadius,
      phase: i * 1.618 + 0.5,
      speed: 0.14 + (i % 5) * 0.035,
      radius: 0.24 + (i % 4) * 0.07,
      pulseSpeed: 1.4 + (i % 5) * 0.32,
      pulsePhase: i * 1.93 + 0.2,
    });
  }

  // --- Sync state ----------------------------------------------------------
  let orbitSpan = worldSize * TILE_SIZE;
  let islandCenterX = 0;
  let islandCenterZ = 0;
  let showGulls = false;
  let showShoreSpray = false;

  // Reused scratch buffers for deterministic firefly/spray anchor selection.
  const fireflyRanks = new Int32Array(FIREFLY_COUNT);
  const fireflyJitterX = new Float32Array(FIREFLY_COUNT);
  const fireflyJitterZ = new Float32Array(FIREFLY_COUNT);
  const sprayRanks = new Int32Array(ATMOSPHERE_SPRAY_POOL);
  const sprayJitterX = new Float32Array(ATMOSPHERE_SPRAY_POOL);
  const sprayJitterZ = new Float32Array(ATMOSPHERE_SPRAY_POOL);

  const sync = (world: VillageWorldState, _plan: VillagePlan): void => {
    const size = world.size;
    orbitSpan = size * TILE_SIZE;
    const backdrop = resolvePlaceBackdrop(world);
    showGulls = backdrop.gulls;
    showShoreSpray = backdrop.shoreSpray;
    gullsRoot.visible = showGulls;

    const center = gridToWorld((size - 1) / 2, (size - 1) / 2, size, 0);
    islandCenterX = center[0];
    islandCenterZ = center[2];

    // Spray motes: deterministic subset of shore-contact water cells that
    // breathe upward near surf (environment fact: shoreSpray).
    spraySites.length = 0;
    if (showShoreSpray) {
      const shoreWater: Array<{ x: number; z: number; y: number }> = [];
      for (let z = 0; z < size; z += 1) {
        const row = world.terrain[z];
        if (!row) continue;
        for (let x = 0; x < size; x += 1) {
          const cell = row[x];
          if (!cell || cell.kind !== "water") continue;
          let touchesLand = false;
          for (let k = 0; k < 4; k += 1) {
            const dx = k === 0 ? 1 : k === 1 ? -1 : 0;
            const dz = k === 2 ? 1 : k === 3 ? -1 : 0;
            const nx = x + dx;
            const nz = z + dz;
            if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
            const neighbor = world.terrain[nz]?.[nx];
            if (neighbor && neighbor.kind !== "water") {
              touchesLand = true;
              break;
            }
          }
          if (!touchesLand) continue;
          const position = gridToWorld(x, z, size, 0);
          shoreWater.push({ x: position[0], z: position[2], y: 0.03 });
        }
      }
      if (shoreWater.length > 0) {
        const rand = mulberry32((world.seed ^ 0x7a3d91c5) >>> 0);
        for (let i = 0; i < ATMOSPHERE_SPRAY_POOL; i += 1) {
          const fraction = (i + rand()) / ATMOSPHERE_SPRAY_POOL;
          sprayRanks[i] = Math.floor(fraction * shoreWater.length);
          sprayJitterX[i] = (rand() - 0.5) * TILE_SIZE * 0.55;
          sprayJitterZ[i] = (rand() - 0.5) * TILE_SIZE * 0.55;
        }
        let nextSpray = 0;
        for (let index = 0; index < shoreWater.length; index += 1) {
          while (
            nextSpray < ATMOSPHERE_SPRAY_POOL &&
            sprayRanks[nextSpray]! <= index
          ) {
            const site = shoreWater[index]!;
            const angle = hashSprayAngle(nextSpray, world.seed);
            spraySites.push({
              anchorX: site.x + sprayJitterX[nextSpray]!,
              anchorY: site.y + (nextSpray % 4) * 0.012,
              anchorZ: site.z + sprayJitterZ[nextSpray]!,
              phase: (nextSpray * 0.618) % 1,
              speed: 0.28 + (nextSpray % 5) * 0.045,
              radius: 0.075 + (nextSpray % 4) * 0.022,
              driftX: Math.cos(angle) * 0.16,
              driftZ: Math.sin(angle) * 0.16,
            });
            nextSpray += 1;
          }
        }
      }
      if (sprayMesh) {
        sprayMesh.count = spraySites.length;
        sprayMesh.visible = spraySites.length > 0;
      }
    } else if (sprayMesh) {
      sprayMesh.count = 0;
      sprayMesh.visible = false;
    }

    // Fireflies re-anchor across meadow / bank cells, scattered deterministically.
    let eligibleCount = 0;
    for (let z = 0; z < size; z += 1) {
      const row = world.terrain[z];
      if (!row) continue;
      for (let x = 0; x < size; x += 1) {
        const cell = row[x];
        if (!cell) continue;
        if (cell.kind === "meadow" || cell.kind === "bank") eligibleCount += 1;
      }
    }

    if (eligibleCount === 0) {
      for (let i = 0; i < FIREFLY_COUNT; i += 1) {
        const firefly = fireflies[i]!;
        const angle = i * GOLDEN_ANGLE + 0.4;
        const radius = 0.6 + (i % 4) * 0.32;
        firefly.anchorX = islandCenterX + Math.cos(angle) * radius;
        firefly.anchorY = 0;
        firefly.anchorZ = islandCenterZ + Math.sin(angle) * radius;
      }
    } else {
      const rand = mulberry32((world.seed ^ 0x51ed270b) >>> 0);
      for (let i = 0; i < FIREFLY_COUNT; i += 1) {
        const fraction = (i + rand()) / FIREFLY_COUNT;
        fireflyRanks[i] = Math.floor(fraction * eligibleCount);
        fireflyJitterX[i] = (rand() - 0.5) * TILE_SIZE * 0.6;
        fireflyJitterZ[i] = (rand() - 0.5) * TILE_SIZE * 0.6;
      }

      let nextFirefly = 0;
      let rank = 0;
      for (let z = 0; z < size && nextFirefly < FIREFLY_COUNT; z += 1) {
        const row = world.terrain[z];
        if (!row) continue;
        for (let x = 0; x < size && nextFirefly < FIREFLY_COUNT; x += 1) {
          const cell = row[x];
          if (!cell) continue;
          if (cell.kind !== "meadow" && cell.kind !== "bank") continue;
          while (
            nextFirefly < FIREFLY_COUNT &&
            fireflyRanks[nextFirefly]! <= rank
          ) {
            const firefly = fireflies[nextFirefly]!;
            const position = gridToWorld(x, z, size, cell.elevation);
            firefly.anchorX = position[0] + fireflyJitterX[nextFirefly]!;
            firefly.anchorY = position[1];
            firefly.anchorZ = position[2] + fireflyJitterZ[nextFirefly]!;
            nextFirefly += 1;
          }
          rank += 1;
        }
      }
    }
  };

  // --- Per-frame update ----------------------------------------------------
  let duskFactor = 0;
  let seasonTarget: VillageSeason = DEFAULT_VILLAGE_SEASON;
  const seasonBlend: SeasonBlend = createSeasonBlend();

  const update = (
    dt: number,
    elapsed: number,
    targetDusk: boolean,
    season?: VillageSeason
  ): void => {
    if (season !== undefined) seasonTarget = season;
    stepSeasonBlend(seasonBlend, seasonTarget, dt, 1.8);
    const windScale =
      seasonBlend.bloom * SEASON_WIND_SCALE.bloom +
      seasonBlend.highWater * SEASON_WIND_SCALE.high_water +
      seasonBlend.winter * SEASON_WIND_SCALE.winter;

    // Wind: low-frequency direction wander and gentle gusting.
    updateWind(elapsed);
    wind.strength *= windScale;

    // Dusk glides toward its target so toggling dusk passes through golden hour.
    const duskTarget = targetDusk ? 1 : 0;
    duskFactor += (duskTarget - duskFactor) * Math.min(1, dt * 1.8);

    // Coastal gulls: larger gliders wheeling over the cove and cliffs.
    gullsRoot.visible = showGulls;
    if (showGulls) {
      for (let i = 0; i < GULL_COUNT; i += 1) {
        const gull = gulls[i]!;
        const radiusX = gull.radiusX * orbitSpan;
        const radiusZ = gull.radiusZ * orbitSpan;
        const angle = elapsed * gull.speed + gull.phase;
        const sinA = Math.sin(angle);
        const cosA = Math.cos(angle);
        let x: number;
        let z: number;
        let vx: number;
        let vz: number;
        let ax: number;
        let az: number;
        if (gull.figureEight) {
          const sin2A = Math.sin(angle * 2);
          const cos2A = Math.cos(angle * 2);
          x = islandCenterX + sinA * radiusX + orbitSpan * 0.06;
          z = islandCenterZ + sin2A * radiusZ + orbitSpan * 0.1;
          vx = cosA * radiusX * gull.speed;
          vz = 2 * cos2A * radiusZ * gull.speed;
          ax = -sinA * radiusX * gull.speed * gull.speed;
          az = -4 * sin2A * radiusZ * gull.speed * gull.speed;
        } else {
          x = islandCenterX + cosA * radiusX + orbitSpan * 0.08;
          z = islandCenterZ + sinA * radiusZ + orbitSpan * 0.12;
          vx = -sinA * radiusX * gull.speed;
          vz = cosA * radiusZ * gull.speed;
          ax = -cosA * radiusX * gull.speed * gull.speed;
          az = -sinA * radiusZ * gull.speed * gull.speed;
        }
        const speedSq = vx * vx + vz * vz;
        const turnRate =
          speedSq > 0.000001 ? (vz * ax - vx * az) / speedSq : 0;
        let bank = -turnRate * 1.35;
        if (bank > 0.5) bank = 0.5;
        else if (bank < -0.5) bank = -0.5;
        const bobTime = elapsed * gull.bobSpeed + gull.bobPhase;
        const y = gull.baseY + Math.sin(bobTime) * 0.42;
        gull.root.position.set(x, y, z);
        gull.root.rotation.x = Math.sin(bobTime * 0.7) * 0.04;
        gull.root.rotation.y = Math.atan2(vx, vz);
        gull.root.rotation.z = bank;
        const glide =
          0.42 +
          0.58 *
            (0.5 + 0.5 * Math.sin(elapsed * 0.16 + gull.phase * 1.4));
        const flap =
          0.16 +
          Math.sin(elapsed * gull.flapSpeed + gull.flapPhase) * 0.34 * glide;
        gull.wingRight.rotation.z = flap;
        gull.wingLeft.rotation.z = -flap;
      }
    }

    // Cliffside spray: tiny cream mist motes rising from shore contact and
    // drifting on the shared wind, fading out as dusk settles.
    if (sprayMesh) {
      sprayMesh.visible = showShoreSpray && spraySites.length > 0;
      if (sprayMesh.visible) {
        sprayMaterial.opacity = 0.36 * (1 - duskFactor * 0.28);
        for (let i = 0; i < spraySites.length; i += 1) {
          const site = spraySites[i]!;
          const life = ((elapsed * site.speed + site.phase) % 1 + 1) % 1;
          const pulse = Math.sin(Math.PI * life);
          const drift = life * life;
          const sway =
            Math.sin(elapsed * 1.4 + site.phase * 6.28) * 0.04 * life;
          sprayDummy.position.set(
            site.anchorX + site.driftX * drift + wind.x * sway,
            site.anchorY + life * 0.34,
            site.anchorZ + site.driftZ * drift + wind.z * sway
          );
          const scale = Math.max(0.001, pulse * site.radius);
          sprayDummy.scale.set(scale * 1.25, scale * 0.9, scale);
          sprayDummy.updateMatrix();
          sprayMesh.setMatrixAt(i, sprayDummy.matrix);
        }
        sprayMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // Swallows: circular and figure-8 orbits high above the island.
    for (let i = 0; i < SWALLOW_COUNT; i += 1) {
      const swallow = swallows[i]!;
      const radiusX = swallow.radiusX * orbitSpan;
      const radiusZ = swallow.radiusZ * orbitSpan;
      const angle = elapsed * swallow.speed + swallow.phase;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);

      let x: number;
      let z: number;
      let vx: number;
      let vz: number;
      let ax: number;
      let az: number;

      if (swallow.figureEight) {
        const sin2A = Math.sin(angle * 2);
        const cos2A = Math.cos(angle * 2);
        x = islandCenterX + sinA * radiusX;
        z = islandCenterZ + sin2A * radiusZ;
        vx = cosA * radiusX * swallow.speed;
        vz = 2 * cos2A * radiusZ * swallow.speed;
        ax = -sinA * radiusX * swallow.speed * swallow.speed;
        az = -4 * sin2A * radiusZ * swallow.speed * swallow.speed;
      } else {
        x = islandCenterX + cosA * radiusX;
        z = islandCenterZ + sinA * radiusZ;
        vx = -sinA * radiusX * swallow.speed;
        vz = cosA * radiusZ * swallow.speed;
        ax = -cosA * radiusX * swallow.speed * swallow.speed;
        az = -sinA * radiusZ * swallow.speed * swallow.speed;
      }

      const speedSq = vx * vx + vz * vz;
      const turnRate =
        speedSq > 0.000001 ? (vz * ax - vx * az) / speedSq : 0;
      let bank = -turnRate * 1.15;
      if (bank > 0.55) bank = 0.55;
      else if (bank < -0.55) bank = -0.55;

      const bobTime = elapsed * swallow.bobSpeed + swallow.bobPhase;
      const bobTime2 = elapsed * swallow.bobSpeed * 1.9 + swallow.phase;
      const y = 5.2 + Math.sin(bobTime) * 0.78 + Math.sin(bobTime2) * 0.22;
      const vy =
        Math.cos(bobTime) * swallow.bobSpeed * 0.78 +
        Math.cos(bobTime2) * swallow.bobSpeed * 1.9 * 0.22;
      let pitch = -vy * 0.25;
      if (pitch > 0.12) pitch = 0.12;
      else if (pitch < -0.12) pitch = -0.12;

      swallow.root.position.set(x, y, z);
      swallow.root.rotation.x = pitch;
      swallow.root.rotation.y = Math.atan2(vx, vz);
      swallow.root.rotation.z = bank;

      // Wings flap gently, easing off into short glides.
      const glide =
        0.35 +
        0.65 *
          (0.5 + 0.5 * Math.sin(elapsed * 0.19 + swallow.phase * 1.7));
      const flap =
        0.34 +
        Math.sin(elapsed * swallow.flapSpeed + swallow.flapPhase) *
          0.22 *
          glide;
      swallow.wingRight.rotation.z = flap;
      swallow.wingLeft.rotation.z = -flap;
    }

    // Fireflies: invisible by day, gently pulsing warm-amber motes at dusk.
    const firefliesVisible = duskFactor >= FIREFLY_DAY_THRESHOLD;
    let firefliesRise = 0;
    if (firefliesVisible) {
      const rawRise =
        (duskFactor - FIREFLY_DAY_THRESHOLD) /
        (1 - FIREFLY_DAY_THRESHOLD);
      const rise = rawRise > 1 ? 1 : rawRise;
      firefliesRise = rise * rise * (3 - 2 * rise);
    }

    fireflyMesh.visible = firefliesVisible;
    if (firefliesVisible) {
      fireflyMaterial.opacity = firefliesRise * 0.9;
      for (let i = 0; i < FIREFLY_COUNT; i += 1) {
        const firefly = fireflies[i]!;
        const angle = elapsed * firefly.speed + firefly.phase;
        const windSway =
          Math.sin(angle * 0.65 + firefly.phase) * 0.1 * wind.strength;
        const x =
          firefly.anchorX +
          Math.sin(angle) * firefly.radius +
          Math.sin(angle * 0.47 + 1.3) * 0.18 +
          wind.x * windSway;
        const z =
          firefly.anchorZ +
          Math.cos(angle * 0.81) * firefly.radius * 0.85 +
          Math.cos(angle * 0.39 + 0.4) * 0.18 +
          wind.z * windSway;
        const y =
          firefly.anchorY +
          0.675 +
          Math.sin(angle * 1.27 + firefly.phase) * 0.3 +
          Math.sin(angle * 0.53 + 0.7) * 0.125;
        fireflyDummy.position.set(x, y, z);
        const pulse =
          0.55 +
          0.4 *
            Math.sin(elapsed * firefly.pulseSpeed + firefly.pulsePhase);
        const scale = Math.max(0.02, firefliesRise * (0.35 + pulse * 0.75));
        fireflyDummy.scale.setScalar(scale);
        fireflyDummy.updateMatrix();
        fireflyMesh.setMatrixAt(i, fireflyDummy.matrix);
      }
      fireflyMesh.instanceMatrix.needsUpdate = true;
    } else {
      fireflyMaterial.opacity = 0;
    }
  };

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (let i = 0; i < geometries.length; i += 1) {
      geometries[i]!.dispose();
    }
    for (let i = 0; i < materials.length; i += 1) {
      materials[i]!.dispose();
    }
    geometries.length = 0;
    materials.length = 0;
    swallows.length = 0;
    gulls.length = 0;
    spraySites.length = 0;
    fireflies.length = 0;
    group.clear();
  };

  const layer: AtmosphereLayer = {
    group,
    wind,
    get duskFactor(): number {
      return duskFactor;
    },
    set duskFactor(value: number) {
      duskFactor = value;
    },
    sync,
    update,
    dispose,
  };

  return layer;
}
