/**
 * Ambient nature layer for the clean watercolor storybook village engine:
 * paper-fold swallows gliding above the island, garden butterflies fluttering
 * low over the flower beds, dusk fireflies drifting over meadow and bank
 * cells, and a soft, slowly wandering wind.
 *
 * Plain Three.js, zero React. Every geometry and material is allocated once in
 * `createAtmosphereLayer` and disposed together in `dispose()`.
 */

import * as THREE from "three";

import { TILE_SIZE, gridToWorld } from "./buildings";
import type { VillagePlan } from "./resolve";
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
  update(dt: number, elapsed: number, targetDusk: boolean): void;
  dispose(): void;
}

const SWALLOW_COUNT = 5;
const BUTTERFLY_COUNT = 8;
const FIREFLY_COUNT = 22;

const SWALLOW_SLATE = "#4f5d6b";
const SWALLOW_CREAM = "#f2eadc";
const BUTTERFLY_OCHRE = "#e8b85c";
const BUTTERFLY_PERIWINKLE = "#8fa8c8";
const FIREFLY_AMBER = "#ffd97d";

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

interface Butterfly {
  root: THREE.Group;
  wingLeft: THREE.Mesh;
  wingRight: THREE.Mesh;
  phase: number;
  speed: number;
  radius: number;
  flapSpeed: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
}

interface Firefly {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  phase: number;
  speed: number;
  radius: number;
  pulseSpeed: number;
  pulsePhase: number;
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

export function createAtmosphereLayer(
  worldSize: number = GRID_SIZE
): AtmosphereLayer {
  const group = new THREE.Group();
  group.name = "village-atmosphere";

  const swallowsRoot = new THREE.Group();
  swallowsRoot.name = "atmosphere-swallows";
  const butterfliesRoot = new THREE.Group();
  butterfliesRoot.name = "atmosphere-butterflies";
  const firefliesRoot = new THREE.Group();
  firefliesRoot.name = "atmosphere-fireflies";
  group.add(swallowsRoot, butterfliesRoot, firefliesRoot);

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
  const butterflyOchreMaterial = trackMaterial(
    new THREE.MeshStandardMaterial({
      color: BUTTERFLY_OCHRE,
      roughness: 0.95,
      metalness: 0,
      side: THREE.DoubleSide,
      flatShading: true,
    })
  );
  const butterflyPeriwinkleMaterial = trackMaterial(
    new THREE.MeshStandardMaterial({
      color: BUTTERFLY_PERIWINKLE,
      roughness: 0.95,
      metalness: 0,
      side: THREE.DoubleSide,
      flatShading: true,
    })
  );

  // Swallow wing: a tiny swept triangle in the XZ plane extending along +X.
  const swallowWingGeometry = trackGeometry(new THREE.BufferGeometry());
  swallowWingGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [0, 0, 0.06, 0.26, 0, -0.01, 0.04, 0, -0.11],
      3
    )
  );
  swallowWingGeometry.setIndex([0, 1, 2]);
  swallowWingGeometry.computeVertexNormals();
  swallowWingGeometry.computeBoundingSphere();

  const swallowBellyGeometry = trackGeometry(
    new THREE.SphereGeometry(0.042, 6, 5)
  );

  // Butterfly wing: a softly folded paper shape (forewing + hindwing).
  const butterflyWingGeometry = trackGeometry(new THREE.BufferGeometry());
  butterflyWingGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        0, 0, 0.06, 0.15, 0.01, 0.11, 0.17, 0.005, 0.01, 0.11, 0, -0.09, 0, 0,
        -0.06,
      ],
      3
    )
  );
  butterflyWingGeometry.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4]);
  butterflyWingGeometry.computeVertexNormals();
  butterflyWingGeometry.computeBoundingSphere();

  const fireflyGeometry = trackGeometry(
    new THREE.SphereGeometry(FIREFLY_RADIUS, 8, 6)
  );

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

  // --- Garden butterflies (up to 8) ----------------------------------------
  const butterflies: Butterfly[] = [];
  for (let i = 0; i < BUTTERFLY_COUNT; i += 1) {
    const root = new THREE.Group();
    root.name = `atmosphere-butterfly-${i}`;
    root.rotation.order = "YXZ";

    const wingMaterial =
      i % 2 === 0 ? butterflyOchreMaterial : butterflyPeriwinkleMaterial;
    const wingRight = new THREE.Mesh(butterflyWingGeometry, wingMaterial);
    const wingLeft = new THREE.Mesh(butterflyWingGeometry, wingMaterial);
    wingLeft.scale.x = -1;
    root.add(wingRight, wingLeft);

    const initialAngle = i * GOLDEN_ANGLE + 0.6;
    const initialSpread = 0.7 + (i % 4) * 0.3;
    const anchorX = Math.cos(initialAngle) * initialSpread;
    const anchorZ = Math.sin(initialAngle) * initialSpread;
    root.position.set(anchorX, 0.55, anchorZ);

    butterfliesRoot.add(root);
    butterflies.push({
      root,
      wingLeft,
      wingRight,
      phase: i * 1.9 + 0.4,
      speed: 0.5 + (i % 5) * 0.09,
      radius: 0.14 + (i % 4) * 0.035,
      flapSpeed: 13 + (i % 4) * 1.6,
      anchorX,
      anchorY: 0,
      anchorZ,
    });
  }

  // --- Dusk fireflies (22) -------------------------------------------------
  const fireflies: Firefly[] = [];
  for (let i = 0; i < FIREFLY_COUNT; i += 1) {
    // One tiny basic material per mote so each can pulse on its own phase.
    const material = trackMaterial(
      new THREE.MeshBasicMaterial({
        color: FIREFLY_AMBER,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const mesh = new THREE.Mesh(fireflyGeometry, material);
    mesh.name = `atmosphere-firefly-${i}`;
    mesh.visible = false;
    mesh.position.set(0, 0.675, 0);
    firefliesRoot.add(mesh);

    const initialAngle = i * GOLDEN_ANGLE + 0.4;
    const initialRadius = 0.6 + (i % 4) * 0.32;
    fireflies.push({
      mesh,
      material,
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
  let meadowCenterX = 0;
  let meadowCenterY = 0;
  let meadowCenterZ = 0;

  // Reused scratch buffers for deterministic firefly anchor selection.
  const fireflyRanks = new Int32Array(FIREFLY_COUNT);
  const fireflyJitterX = new Float32Array(FIREFLY_COUNT);
  const fireflyJitterZ = new Float32Array(FIREFLY_COUNT);

  const sync = (world: VillageWorldState, plan: VillagePlan): void => {
    const size = world.size;
    orbitSpan = size * TILE_SIZE;

    const center = gridToWorld((size - 1) / 2, (size - 1) / 2, size, 0);
    islandCenterX = center[0];
    islandCenterZ = center[2];

    // Find the village's meadow centre (fallback for butterflies pre-garden).
    let meadowSumX = 0;
    let meadowSumZ = 0;
    let meadowCount = 0;
    for (let z = 0; z < size; z += 1) {
      const row = world.terrain[z];
      if (!row) continue;
      for (let x = 0; x < size; x += 1) {
        const cell = row[x];
        if (cell?.kind !== "meadow") continue;
        meadowSumX += x;
        meadowSumZ += z;
        meadowCount += 1;
      }
    }
    if (meadowCount > 0) {
      const meadow = gridToWorld(
        meadowSumX / meadowCount,
        meadowSumZ / meadowCount,
        size,
        0
      );
      meadowCenterX = meadow[0];
      meadowCenterY = meadow[1];
      meadowCenterZ = meadow[2];
    } else {
      meadowCenterX = islandCenterX;
      meadowCenterY = 0;
      meadowCenterZ = islandCenterZ;
    }

    // Butterflies re-anchor over garden beds, or over the meadow centre.
    const gardens = plan.gardens;
    for (let i = 0; i < BUTTERFLY_COUNT; i += 1) {
      const butterfly = butterflies[i]!;
      if (gardens.length > 0) {
        const garden = gardens[i % gardens.length]!;
        const position = gridToWorld(
          garden.x,
          garden.z,
          size,
          garden.elevation
        );
        const gardenAngle = ((garden.seed % 1024) / 1024) * Math.PI * 2;
        const angle = gardenAngle + i * GOLDEN_ANGLE;
        const offset = 0.12 + (i % 4) * 0.04;
        butterfly.anchorX = position[0] + Math.cos(angle) * offset;
        butterfly.anchorY = position[1];
        butterfly.anchorZ = position[2] + Math.sin(angle) * offset;
      } else {
        const angle = i * GOLDEN_ANGLE + 0.6;
        const spread = 0.65 + (i % 4) * 0.3;
        butterfly.anchorX = meadowCenterX + Math.cos(angle) * spread;
        butterfly.anchorY = meadowCenterY;
        butterfly.anchorZ = meadowCenterZ + Math.sin(angle) * spread;
      }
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

  const update = (dt: number, elapsed: number, targetDusk: boolean): void => {
    // Wind: low-frequency direction wander and gentle gusting.
    updateWind(elapsed);

    // Dusk glides toward its target so toggling dusk passes through golden hour.
    const duskTarget = targetDusk ? 1 : 0;
    duskFactor += (duskTarget - duskFactor) * Math.min(1, dt * 1.8);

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

    // Butterflies: tiny paired wings fluttering low over gardens / meadow.
    for (let i = 0; i < BUTTERFLY_COUNT; i += 1) {
      const butterfly = butterflies[i]!;
      const angle = elapsed * butterfly.speed + butterfly.phase;
      const radius = butterfly.radius;

      const windPush =
        Math.sin(angle * 0.6 + butterfly.phase) * 0.08 * wind.strength;
      const x =
        butterfly.anchorX +
        Math.sin(angle) * radius +
        Math.sin(angle * 2.7 + 0.6) * radius * 0.22 +
        wind.x * windPush;
      const z =
        butterfly.anchorZ +
        Math.cos(angle * 0.83) * radius * 0.78 +
        Math.cos(angle * 2.3 + 1.1) * radius * 0.18 +
        wind.z * windPush;
      const y =
        butterfly.anchorY +
        0.55 +
        Math.sin(angle * 1.6 + 0.4) * 0.16 +
        Math.sin(angle * 0.9) * 0.04;

      butterfly.root.position.set(x, y, z);
      const headingX =
        Math.cos(angle) * 1 +
        Math.cos(angle * 2.7 + 0.6) * 2.7 * 0.22;
      const headingZ =
        -Math.sin(angle * 0.83) * 0.83 * 0.78 -
        Math.sin(angle * 2.3 + 1.1) * 2.3 * 0.18;
      butterfly.root.rotation.y = Math.atan2(headingX, headingZ);

      const fold =
        0.26 +
        (0.5 + 0.5 * Math.sin(elapsed * butterfly.flapSpeed + butterfly.phase * 3.1)) *
          0.72;
      butterfly.wingRight.rotation.z = fold;
      butterfly.wingLeft.rotation.z = -fold;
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

    for (let i = 0; i < FIREFLY_COUNT; i += 1) {
      const firefly = fireflies[i]!;
      const angle = elapsed * firefly.speed + firefly.phase;

      firefly.mesh.visible = firefliesVisible;
      if (firefliesVisible) {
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
        firefly.mesh.position.set(x, y, z);

        const pulse =
          0.55 +
          0.4 *
            Math.sin(elapsed * firefly.pulseSpeed + firefly.pulsePhase);
        firefly.material.opacity = firefliesRise * pulse;
      } else {
        firefly.material.opacity = 0;
      }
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
    butterflies.length = 0;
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
